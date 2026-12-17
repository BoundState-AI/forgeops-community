// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';

import { createHash, randomUUID } from 'node:crypto';

import {
  canonicalNotApplicablePayload,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_ROLE_PEOPLE,
} from '@forgeops/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { v7 as uuidv7 } from 'uuid';

import { AuditService } from '../../src/audit/audit.service';
import { PrismaIdentityStore } from '../../src/identity/prisma-identity.store';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { PrismaTailoringStore } from '../../src/tailoring/prisma-tailoring.store';

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const organizationId = SYNTHETIC_ORGANIZATION_ID;
const actorPersonId = SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId;
const actorSessionId = uuidv7();

const requirementSetId = uuidv7();
const rootRequirementId = uuidv7();
const childRequirementId = uuidv7();
const grandchildRequirementId = uuidv7();
const raceRequirementId = uuidv7();
const caseRequirementId = uuidv7();
const inheritanceRootRequirementId = uuidv7();
const inheritanceChildRequirementId = uuidv7();
const inheritanceGrandchildRequirementId = uuidv7();
const overrideRootRequirementId = uuidv7();
const overrideChildRequirementId = uuidv7();
const independentAxesRequirementId = uuidv7();
const documentId = uuidv7();
const documentRevisionId = uuidv7();
const programId = uuidv7();
const projectId = uuidv7();
const foreignOrganizationId = uuidv7();
const foreignProgramId = uuidv7();
const foreignProjectId = uuidv7();
const tailoringSchemeId = uuidv7();
const tailoringCodeId = uuidv7();

let prisma: PrismaService;
let store: PrismaTailoringStore;
let initialized = false;
const recordedAssessmentIds: string[] = [];
const recordedApplicabilityRequestIds: string[] = [];
const recordedApplicabilityApprovalIds: string[] = [];
const recordedStatusAxisIds: string[] = [];

const assessmentRaceGateClassId = 1_230_451;
const assessmentRaceGateObjectId = 7_650_321;

interface AdvisoryWaiters {
  gateWaiters: bigint;
  otherWaiters: bigint;
}

function assessmentWrite(
  sourceRequirementId: string,
  overrides: Partial<{
    applicability: 'APPLICABLE' | 'NOT_APPLICABLE' | 'UNDETERMINED';
    tailoringSchemeId: string | null;
    code: string | null;
    rationale: string | null;
    supersedesAssessmentId: string | null;
    applicabilityRequestId: string | null;
  }> = {},
) {
  return {
    organizationId,
    actorPersonId,
    actorSessionId,
    assessment: {
      projectId,
      sourceRequirementId,
      applicability: 'UNDETERMINED' as const,
      tailoringSchemeId,
      code: null,
      rationale: null,
      evidence: [],
      supersedesAssessmentId: null,
      ...overrides,
    },
  };
}

async function createNotApplicableRequest(
  sourceRequirementId: string,
  rationale: string,
  supersedesAssessmentId: string | null = null,
) {
  const canonicalPayload = canonicalNotApplicablePayload({
    tailoringSchemeId,
    code: null,
    rationale,
    supersedesAssessmentId,
  });
  const result = await store.createApplicabilityRequest({
    organizationId,
    actorPersonId,
    actorSessionId,
    request: {
      projectId,
      sourceRequirementId,
      tailoringSchemeId,
      code: null,
      rationale,
      supersedesAssessmentId,
    },
    payloadDigest: createHash('sha256').update(canonicalPayload, 'utf8').digest('hex'),
  });

  if (result.kind !== 'CREATED') {
    throw new Error(`Expected applicability request to be created, got ${result.kind}.`);
  }

  recordedApplicabilityRequestIds.push(result.request.id);
  return result.request;
}

async function approveNotApplicableRequest(requestId: string) {
  const result = await store.approveApplicabilityRequest({
    organizationId,
    actorPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
    actorSessionId: null,
    requestId,
  });

  if (result.kind !== 'APPROVED') {
    throw new Error(`Expected applicability request to be approved, got ${result.kind}.`);
  }

  recordedApplicabilityApprovalIds.push(result.approval.id);
  return result.approval;
}

async function recorded(
  write: ReturnType<typeof assessmentWrite>,
): Promise<{ id: string; supersedesAssessmentId: string | null }> {
  const result = await store.recordAssessment(write);

  expect(result.kind).toBe('RECORDED');

  if (result.kind !== 'RECORDED') {
    throw new Error(`Expected assessment to record, got ${result.kind}.`);
  }

  recordedAssessmentIds.push(result.assessment.id);
  return result.assessment;
}

/**
 * Wait until both racing transactions reached a deliberate database barrier.
 * With the cell lock present, one waits in the test insert trigger and the
 * other waits on the cell lock. Without it, both reach the trigger after
 * observing an empty cell, which is a distinctly observable two-waiter state.
 */
async function waitForAssessmentRaceContention(): Promise<{
  gateWaiters: number;
  otherWaiters: number;
}> {
  const deadline = Date.now() + 5_000;

  while (Date.now() < deadline) {
    const rows = await prisma.$queryRawUnsafe<AdvisoryWaiters[]>(
      `SELECT
         count(*) FILTER (
           WHERE classid = $1::int AND objid = $2::int AND NOT granted
         ) AS "gateWaiters",
         count(*) FILTER (
           WHERE NOT granted AND NOT (classid = $1::int AND objid = $2::int)
         ) AS "otherWaiters"
       FROM pg_locks
      WHERE locktype = 'advisory'`,
      assessmentRaceGateClassId,
      assessmentRaceGateObjectId,
    );
    const observed = rows[0];
    const gateWaiters = Number(observed?.gateWaiters ?? 0n);
    const otherWaiters = Number(observed?.otherWaiters ?? 0n);

    if (gateWaiters >= 2 || (gateWaiters === 1 && otherWaiters >= 1)) {
      return { gateWaiters, otherWaiters };
    }

    await new Promise<void>((resolve) => setTimeout(resolve, 10));
  }

  throw new Error('Timed out waiting for both tailoring assessment writers to contend.');
}

beforeAll(async () => {
  prisma = new PrismaService();
  const audit = new AuditService(
    () => new Date(),
    () => uuidv7(),
  );
  store = new PrismaTailoringStore(prisma, audit);
  // M2.3 repair: create the actorSessionId through the production identity store
  // so ta_requests_requester_session_fkey is satisfied for applicability requests.
  const identityStore = new PrismaIdentityStore(prisma, audit);
  await identityStore.createSession({
    id: actorSessionId,
    organizationId,
    personId: actorPersonId,
    identityId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.identityId,
    tokenHash: sha256(`synthetic-t1-matrix-${actorSessionId}`),
    expiresAt: new Date('2030-01-01T00:00:00.000Z'),
  });
  await prisma.program.create({
    data: {
      id: programId,
      organizationId,
      name: 'Synthetic matrix integration program',
      description: 'Owns the isolated T1 matrix integration project.',
    },
  });
  await prisma.project.create({
    data: {
      id: projectId,
      organizationId,
      programId,
      name: 'Synthetic matrix integration project',
      description: 'Isolated from the seeded T2 active tailoring scheme.',
    },
  });

  await prisma.document.create({
    data: {
      id: documentId,
      organizationId,
      documentNumber: `MATRIX-${randomUUID().slice(0, 8)}`,
      title: 'Synthetic tailoring matrix source',
    },
  });
  await prisma.documentRevision.create({
    data: {
      id: documentRevisionId,
      organizationId,
      documentId,
      revisionLabel: 'A',
      contentHashAlgorithm: 'SHA-256',
      contentHashDigest: 'a'.repeat(64),
      authoredByPersonId: actorPersonId,
    },
  });
  for (const state of ['UNDER_REVIEW', 'APPROVED', 'RELEASED'] as const) {
    await prisma.documentRevision.update({ where: { id: documentRevisionId }, data: { state } });
  }

  await prisma.requirementSet.create({
    data: {
      id: requirementSetId,
      organizationId,
      documentRevisionId,
      sourceFileSha256: randomUUID().replaceAll('-', '').padEnd(64, '0').slice(0, 64),
      sourceFileName: 'matrix-regression.csv',
      importedByPersonId: actorPersonId,
      requirementCount: 11,
    },
  });
  // Write physically parent-first to satisfy the immediate self FK, while the
  // stored ordinal deliberately keeps the source file's child-first order.
  await prisma.sourceRequirement.createMany({
    data: [
      {
        id: rootRequirementId,
        organizationId,
        requirementSetId,
        documentRevisionId,
        sourceTag: 'ROOT',
        verbatimText: 'Root requirement.',
        sourceModality: null,
        locatorPage: 1,
        locatorSection: '1',
        locatorAdditional: {},
        parentId: null,
        ordinal: 1,
        provenance: 'STRUCTURED_IMPORT',
      },
      {
        id: childRequirementId,
        organizationId,
        requirementSetId,
        documentRevisionId,
        sourceTag: 'CHILD',
        verbatimText: 'Child requirement.',
        sourceModality: 'shall',
        locatorPage: 1,
        locatorSection: '1.1',
        locatorAdditional: {},
        parentId: rootRequirementId,
        ordinal: 0,
        provenance: 'STRUCTURED_IMPORT',
      },
      {
        id: grandchildRequirementId,
        organizationId,
        requirementSetId,
        documentRevisionId,
        sourceTag: 'GRANDCHILD',
        verbatimText: 'Grandchild requirement.',
        sourceModality: null,
        locatorPage: 1,
        locatorSection: '1.1.1',
        locatorAdditional: {},
        parentId: childRequirementId,
        ordinal: 2,
        provenance: 'STRUCTURED_IMPORT',
      },
      {
        id: raceRequirementId,
        organizationId,
        requirementSetId,
        documentRevisionId,
        sourceTag: 'RACE',
        verbatimText: 'Concurrent first-assessment requirement.',
        sourceModality: null,
        locatorPage: 2,
        locatorSection: '2',
        locatorAdditional: {},
        parentId: null,
        ordinal: 3,
        provenance: 'STRUCTURED_IMPORT',
      },
      {
        id: caseRequirementId,
        organizationId,
        requirementSetId,
        documentRevisionId,
        sourceTag: 'CASE',
        verbatimText: 'UUID spelling regression requirement.',
        sourceModality: null,
        locatorPage: 2,
        locatorSection: '2.1',
        locatorAdditional: {},
        parentId: null,
        ordinal: 4,
        provenance: 'STRUCTURED_IMPORT',
      },
      {
        id: inheritanceRootRequirementId,
        organizationId,
        requirementSetId,
        documentRevisionId,
        sourceTag: 'INHERITANCE-ROOT',
        verbatimText: 'Compound applicability parent.',
        sourceModality: 'shall',
        locatorPage: 3,
        locatorSection: '3',
        locatorAdditional: {},
        parentId: null,
        ordinal: 5,
        provenance: 'STRUCTURED_IMPORT',
      },
      {
        id: inheritanceChildRequirementId,
        organizationId,
        requirementSetId,
        documentRevisionId,
        sourceTag: 'INHERITANCE-CHILD',
        verbatimText: 'Compound applicability child.',
        sourceModality: 'shall',
        locatorPage: 3,
        locatorSection: '3.1',
        locatorAdditional: {},
        parentId: inheritanceRootRequirementId,
        ordinal: 6,
        provenance: 'STRUCTURED_IMPORT',
      },
      {
        id: inheritanceGrandchildRequirementId,
        organizationId,
        requirementSetId,
        documentRevisionId,
        sourceTag: 'INHERITANCE-GRANDCHILD',
        verbatimText: 'Compound applicability grandchild.',
        sourceModality: 'shall',
        locatorPage: 3,
        locatorSection: '3.1.1',
        locatorAdditional: {},
        parentId: inheritanceChildRequirementId,
        ordinal: 7,
        provenance: 'STRUCTURED_IMPORT',
      },
      {
        id: overrideRootRequirementId,
        organizationId,
        requirementSetId,
        documentRevisionId,
        sourceTag: 'OVERRIDE-ROOT',
        verbatimText: 'Explicit override parent.',
        sourceModality: 'shall',
        locatorPage: 4,
        locatorSection: '4',
        locatorAdditional: {},
        parentId: null,
        ordinal: 8,
        provenance: 'STRUCTURED_IMPORT',
      },
      {
        id: overrideChildRequirementId,
        organizationId,
        requirementSetId,
        documentRevisionId,
        sourceTag: 'OVERRIDE-CHILD',
        verbatimText: 'Explicit override child.',
        sourceModality: 'shall',
        locatorPage: 4,
        locatorSection: '4.1',
        locatorAdditional: {},
        parentId: overrideRootRequirementId,
        ordinal: 9,
        provenance: 'STRUCTURED_IMPORT',
      },
      {
        id: independentAxesRequirementId,
        organizationId,
        requirementSetId,
        documentRevisionId,
        sourceTag: 'INDEPENDENT-AXES',
        verbatimText: 'Independent status axes requirement.',
        sourceModality: 'shall',
        locatorPage: 5,
        locatorSection: '5',
        locatorAdditional: {},
        parentId: null,
        ordinal: 10,
        provenance: 'STRUCTURED_IMPORT',
      },
    ],
  });

  await prisma.$transaction(async (transaction) => {
    await transaction.tailoringScheme.create({
      data: {
        id: tailoringSchemeId,
        organizationId,
        projectId,
        name: 'T1 compatibility scheme',
        description: 'Defined only for matrix integration assertions.',
        isActive: true,
      },
    });
    await transaction.tailoringCode.create({
      data: {
        id: tailoringCodeId,
        organizationId,
        tailoringSchemeId,
        codeId: 'TAILOR-01',
        label: 'Tailor 01',
        definition: 'A synthetic integration-test tailoring code.',
      },
    });
  });

  await prisma.organization.create({
    data: {
      id: foreignOrganizationId,
      legalName: 'Synthetic Matrix Foreign Organization',
      displayName: 'Synthetic Matrix Foreign',
      timezone: 'UTC',
      dataRetentionPolicy: {},
      securityConfiguration: {},
    },
  });
  await prisma.program.create({
    data: {
      id: foreignProgramId,
      organizationId: foreignOrganizationId,
      name: 'Synthetic foreign program',
      description: 'Isolation fixture.',
    },
  });
  await prisma.project.create({
    data: {
      id: foreignProjectId,
      organizationId: foreignOrganizationId,
      programId: foreignProgramId,
      name: 'Synthetic foreign project',
      description: 'Isolation fixture.',
    },
  });
  initialized = true;
});

afterAll(async () => {
  try {
    if (!initialized) {
      return;
    }

    // Trigger suppression is transaction-scoped. If any cleanup statement
    // fails, PostgreSQL rolls the ALTERs back too, rather than leaving the next
    // test run with an append-only guard silently disabled.
    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(
        'ALTER TABLE activity_events DISABLE TRIGGER activity_events_no_update_delete',
      );
      await tx.$executeRawUnsafe(
        'ALTER TABLE tailoring_assessments DISABLE TRIGGER tailoring_assessments_no_delete',
      );
      await tx.$executeRawUnsafe(
        'ALTER TABLE requirement_status_axes DISABLE TRIGGER requirement_status_axes_no_delete',
      );
      await tx.$executeRawUnsafe(
        'ALTER TABLE source_requirements DISABLE TRIGGER source_requirements_no_delete',
      );
      await tx.$executeRawUnsafe(
        'ALTER TABLE tailoring_codes DISABLE TRIGGER tailoring_codes_immutable',
      );
      await tx.$executeRawUnsafe(
        'ALTER TABLE tailoring_schemes DISABLE TRIGGER tailoring_schemes_immutable',
      );
      await tx.$executeRawUnsafe(
        'ALTER TABLE tailoring_applicability_approvals DISABLE TRIGGER ta_approvals_no_delete',
      );
      await tx.$executeRawUnsafe(
        'ALTER TABLE tailoring_applicability_requests DISABLE TRIGGER ta_requests_no_delete',
      );

      await tx.activityEvent.deleteMany({
        where: {
          organizationId,
          objectId: {
            in: [
              ...recordedAssessmentIds,
              ...recordedApplicabilityRequestIds,
              ...recordedApplicabilityApprovalIds,
              ...recordedStatusAxisIds,
              actorSessionId,
            ],
          },
        },
      });
      await tx.tailoringAssessment.deleteMany({
        where: {
          organizationId,
          sourceRequirementId: {
            in: [
              rootRequirementId,
              childRequirementId,
              grandchildRequirementId,
              raceRequirementId,
              caseRequirementId,
              inheritanceRootRequirementId,
              inheritanceChildRequirementId,
              inheritanceGrandchildRequirementId,
              overrideRootRequirementId,
              overrideChildRequirementId,
              independentAxesRequirementId,
            ],
          },
        },
      });
      await tx.tailoringApplicabilityApproval.deleteMany({
        where: { organizationId, id: { in: recordedApplicabilityApprovalIds } },
      });
      await tx.tailoringApplicabilityRequest.deleteMany({
        where: { organizationId, id: { in: recordedApplicabilityRequestIds } },
      });
      await tx.requirementStatusAxisRecord.deleteMany({
        where: { organizationId, id: { in: recordedStatusAxisIds } },
      });
      await tx.sourceRequirement.deleteMany({ where: { requirementSetId } });
      await tx.tailoringCode.delete({ where: { id: tailoringCodeId } });
      await tx.tailoringScheme.delete({ where: { id: tailoringSchemeId } });
      await tx.project.delete({ where: { id: projectId } });
      await tx.program.delete({ where: { id: programId } });
      await tx.authSession.delete({ where: { id: actorSessionId } });

      await tx.$executeRawUnsafe(
        'ALTER TABLE source_requirements ENABLE TRIGGER source_requirements_no_delete',
      );
      await tx.$executeRawUnsafe(
        'ALTER TABLE tailoring_assessments ENABLE TRIGGER tailoring_assessments_no_delete',
      );
      await tx.$executeRawUnsafe(
        'ALTER TABLE requirement_status_axes ENABLE TRIGGER requirement_status_axes_no_delete',
      );
      await tx.$executeRawUnsafe(
        'ALTER TABLE activity_events ENABLE TRIGGER activity_events_no_update_delete',
      );
      await tx.$executeRawUnsafe(
        'ALTER TABLE tailoring_codes ENABLE TRIGGER tailoring_codes_immutable',
      );
      await tx.$executeRawUnsafe(
        'ALTER TABLE tailoring_schemes ENABLE TRIGGER tailoring_schemes_immutable',
      );
      await tx.$executeRawUnsafe(
        'ALTER TABLE tailoring_applicability_requests ENABLE TRIGGER ta_requests_no_delete',
      );
      await tx.$executeRawUnsafe(
        'ALTER TABLE tailoring_applicability_approvals ENABLE TRIGGER ta_approvals_no_delete',
      );
    });

    await prisma.requirementSet.delete({ where: { id: requirementSetId } });
    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(
        'ALTER TABLE document_revisions DISABLE TRIGGER document_revisions_no_released_delete',
      );
      await tx.documentRevision.delete({ where: { id: documentRevisionId } });
      await tx.$executeRawUnsafe(
        'ALTER TABLE document_revisions ENABLE TRIGGER document_revisions_no_released_delete',
      );
    });
    await prisma.document.delete({ where: { id: documentId } });
    await prisma.project.delete({ where: { id: foreignProjectId } });
    await prisma.program.delete({ where: { id: foreignProgramId } });
    await prisma.organization.delete({ where: { id: foreignOrganizationId } });
  } finally {
    await prisma.$disconnect();
  }
});

describe('T1: matrix reads preserve source order and tenant scope', () => {
  it('returns ordinal order, iterative parent depth, and no other tenant project matrix', async () => {
    const matrix = await store.matrix(organizationId, { projectId, requirementSetId });

    expect(matrix.map((row) => row.requirement.sourceTag)).toEqual([
      'CHILD',
      'ROOT',
      'GRANDCHILD',
      'RACE',
      'CASE',
      'INHERITANCE-ROOT',
      'INHERITANCE-CHILD',
      'INHERITANCE-GRANDCHILD',
      'OVERRIDE-ROOT',
      'OVERRIDE-CHILD',
      'INDEPENDENT-AXES',
    ]);
    expect(matrix.map((row) => row.depth)).toEqual([1, 0, 2, 0, 0, 0, 1, 2, 0, 1, 0]);
    expect(matrix.map((row) => row.assessment)).toEqual(Array.from({ length: 11 }, () => null));

    const requirementSets = await store.listRequirementSets(organizationId, projectId);
    expect(requirementSets).toContainEqual(
      expect.objectContaining({
        id: requirementSetId,
        documentRevisionId,
        sourceFileName: 'matrix-regression.csv',
        requirementCount: 11,
      }),
    );

    await expect(
      store.matrix(organizationId, { projectId: foreignProjectId, requirementSetId }),
    ).resolves.toEqual([]);
    await expect(store.listRequirementSets(organizationId, foreignProjectId)).resolves.toEqual([]);
  });
});

describe('T1: assessments supersede, remain readable, and audit atomically', () => {
  it('retires exactly the named current decision and presents only its successor', async () => {
    const first = await recorded(
      assessmentWrite(childRequirementId, {
        applicability: 'UNDETERMINED',
        rationale: 'Applicability is not yet settled for the optional subsystem.',
      }),
    );
    const second = await recorded(
      assessmentWrite(childRequirementId, {
        applicability: 'APPLICABLE',
        code: 'TAILOR-01',
        rationale: 'The latest scope declaration now includes the subsystem.',
        supersedesAssessmentId: first.id,
      }),
    );

    expect(second.supersedesAssessmentId).toBe(first.id);

    const history = await store.assessmentHistory(organizationId, projectId, childRequirementId);
    expect(history.map((assessment) => assessment.id)).toEqual([first.id, second.id]);
    expect(history[0]?.supersededAt).not.toBeNull();
    expect(history[1]?.supersededAt).toBeNull();

    const matrix = await store.matrix(organizationId, { projectId, requirementSetId });
    expect(matrix[0]?.assessment?.id).toBe(second.id);

    const events = await prisma.activityEvent.findMany({
      where: { organizationId, objectId: { in: [first.id, second.id] } },
      orderBy: { objectId: 'asc' },
    });
    expect(events).toHaveLength(2);
    expect(events.every((event) => event.action === 'tailoring.assessments.record')).toBe(true);
    expect(events.every((event) => event.actorSessionId === actorSessionId)).toBe(true);
  });

  it('rejects a stale predecessor and lets the partial unique index refuse a second current row', async () => {
    const current = await store.assessmentHistory(organizationId, projectId, childRequirementId);
    const first = current[0];
    const second = current[1];

    if (!first || !second) {
      throw new Error('The supersession fixture did not create two assessments.');
    }

    await expect(
      store.recordAssessment(
        assessmentWrite(childRequirementId, {
          applicability: 'UNDETERMINED',
          supersedesAssessmentId: first.id,
        }),
      ),
    ).resolves.toEqual({ kind: 'PREDECESSOR_CONFLICT', currentAssessmentId: second.id });

    // The service uses predecessor matching, but the partial unique index is
    // still the final guard against a repair script or future service inserting
    // a second current decision directly.
    await expect(
      prisma.tailoringAssessment.create({
        data: {
          id: uuidv7(),
          organizationId,
          projectId,
          sourceRequirementId: childRequirementId,
          applicability: 'UNDETERMINED',
          code: null,
          rationale: null,
          adjudicatedByPersonId: actorPersonId,
          supersedesAssessmentId: null,
        },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('canonicalizes UUID spelling before comparing an optimistic predecessor', async () => {
    const first = await recorded(assessmentWrite(caseRequirementId));
    const second = await recorded(
      assessmentWrite(caseRequirementId.toUpperCase(), {
        applicability: 'APPLICABLE',
        rationale: 'The source row is deliberately submitted with uppercase UUID spelling.',
        supersedesAssessmentId: first.id.toUpperCase(),
      }),
    );

    expect(second.supersedesAssessmentId).toBe(first.id);
    expect(
      await store.assessmentHistory(organizationId, projectId, caseRequirementId),
    ).toHaveLength(2);
  });

  it('serializes mixed-case concurrent first decisions before either can insert', async () => {
    const gateFunction = `forgeops_t1_assessment_gate_${randomUUID().replaceAll('-', '')}`;
    const gateTrigger = `t1_assessment_gate_${randomUUID().replaceAll('-', '')}`;
    const upperCaseWrite = assessmentWrite(raceRequirementId.toUpperCase());
    upperCaseWrite.organizationId = organizationId.toUpperCase();
    upperCaseWrite.assessment.projectId = projectId.toUpperCase();
    let attempts:
      | [ReturnType<typeof store.recordAssessment>, ReturnType<typeof store.recordAssessment>]
      | undefined;

    try {
      // This is a test-only barrier at the moment a writer would insert. The
      // names and UUID interpolation are generated here, not user input.
      await prisma.$executeRawUnsafe(
        `CREATE FUNCTION ${gateFunction}() RETURNS trigger
           LANGUAGE plpgsql AS $$
         BEGIN
           IF NEW.project_id = '${projectId}'::uuid
              AND NEW.source_requirement_id = '${raceRequirementId}'::uuid THEN
             PERFORM pg_advisory_xact_lock(${String(assessmentRaceGateClassId)}, ${String(assessmentRaceGateObjectId)});
           END IF;
           RETURN NEW;
         END;
         $$`,
      );
      await prisma.$executeRawUnsafe(
        `CREATE TRIGGER ${gateTrigger}
           BEFORE INSERT ON tailoring_assessments
           FOR EACH ROW EXECUTE FUNCTION ${gateFunction}()`,
      );

      const contention = await prisma.$transaction(async (gate) => {
        await gate.$executeRawUnsafe(
          `SELECT pg_advisory_xact_lock(${String(assessmentRaceGateClassId)}, ${String(assessmentRaceGateObjectId)})`,
        );
        attempts = [
          store.recordAssessment(assessmentWrite(raceRequirementId)),
          store.recordAssessment(upperCaseWrite),
        ];

        return waitForAssessmentRaceContention();
      });

      if (!attempts) {
        throw new Error('The concurrent assessment attempts were not started.');
      }

      const settled = await Promise.allSettled(attempts);

      // Removing the production cell lock makes both writers wait on this
      // insert gate (two gate waiters), proving both saw an empty cell before
      // either one inserted. The production lock instead produces one gate
      // waiter and one waiter on the cell lock.
      expect(contention.gateWaiters).toBe(1);
      expect(contention.otherWaiters).toBeGreaterThanOrEqual(1);
      expect(settled.every((outcome) => outcome.status === 'fulfilled')).toBe(true);

      const results = settled.map((outcome) => {
        if (outcome.status === 'rejected') {
          throw outcome.reason;
        }

        return outcome.value;
      });
      const successful = results.filter(
        (result): result is Extract<typeof result, { kind: 'RECORDED' }> =>
          result.kind === 'RECORDED',
      );
      const conflicts = results.filter(
        (result): result is Extract<typeof result, { kind: 'PREDECESSOR_CONFLICT' }> =>
          result.kind === 'PREDECESSOR_CONFLICT',
      );

      expect(successful).toHaveLength(1);
      expect(conflicts).toHaveLength(1);
      expect(conflicts[0]?.currentAssessmentId).toBe(successful[0]?.assessment.id);

      if (!successful[0]) {
        throw new Error('The concurrent assessment fixture did not produce a winner.');
      }

      recordedAssessmentIds.push(successful[0].assessment.id);
      expect(
        await store.assessmentHistory(organizationId, projectId, raceRequirementId),
      ).toHaveLength(1);
    } finally {
      if (attempts) {
        await Promise.allSettled(attempts);
      }

      await prisma.$executeRawUnsafe(
        `DROP TRIGGER IF EXISTS ${gateTrigger} ON tailoring_assessments`,
      );
      await prisma.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${gateFunction}()`);
    }
  });

  it('refuses a direct in-place rewrite of the current assessment', async () => {
    const current = await prisma.tailoringAssessment.findFirstOrThrow({
      where: {
        organizationId,
        projectId,
        sourceRequirementId: childRequirementId,
        supersededAt: null,
      },
    });

    await expect(
      prisma.tailoringAssessment.update({
        where: { id: current.id },
        data: { rationale: 'rewritten without a supersession record' },
      }),
    ).rejects.toThrow(/immutable/i);
  });

  it('propagates an audit uniqueness failure instead of mislabeling it as a stale predecessor', async () => {
    const current = await prisma.tailoringAssessment.findFirstOrThrow({
      where: {
        organizationId,
        projectId,
        sourceRequirementId: childRequirementId,
        supersededAt: null,
      },
    });
    const existingEvent = await prisma.activityEvent.findFirstOrThrow({
      where: { organizationId, objectId: current.id },
      select: { id: true },
    });
    const collisionAudit = new AuditService(
      () => new Date(),
      () => existingEvent.id,
    );
    const collisionStore = new PrismaTailoringStore(prisma, collisionAudit);

    // P2002 here is an ActivityEvent primary-key collision, not the matrix's
    // partial unique index. The transaction must roll back and expose that
    // operational failure instead of pretending another editor won the cell.
    await expect(
      collisionStore.recordAssessment(
        assessmentWrite(childRequirementId, { supersedesAssessmentId: current.id }),
      ),
    ).rejects.toMatchObject({ code: 'P2002' });

    const history = await store.assessmentHistory(organizationId, projectId, childRequirementId);
    expect(history).toHaveLength(2);
    expect(history.at(-1)).toMatchObject({ id: current.id, supersededAt: null });
  });

  it('lets a normal decision stand but refuses a direct judgement without its rationale', async () => {
    // The service gives a human-readable BAD_REQUEST first; this direct write
    // proves a repair script cannot bypass the same rule behind its back.
    await expect(
      prisma.tailoringAssessment.create({
        data: {
          id: uuidv7(),
          organizationId,
          projectId,
          sourceRequirementId: rootRequirementId,
          applicability: 'NOT_APPLICABLE',
          code: null,
          rationale: null,
          adjudicatedByPersonId: actorPersonId,
          supersedesAssessmentId: null,
        },
      }),
    ).rejects.toThrow(/not-applicable tailoring assessment requires a rationale/i);
  });

  it('refuses a direct nonpositive locator page before it can become unreadable data', async () => {
    // The parser rejects this too, but the CHECK is the guard against repair
    // scripts and any future caller that bypasses the shared transport schema.
    await expect(
      prisma.sourceRequirement.create({
        data: {
          id: uuidv7(),
          organizationId,
          requirementSetId,
          documentRevisionId,
          sourceTag: `INVALID-PAGE-${randomUUID()}`,
          verbatimText: 'A direct write must not admit page zero.',
          sourceModality: null,
          locatorPage: 0,
          locatorSection: null,
          locatorAdditional: {},
          parentId: null,
          ordinal: 9_999,
          provenance: 'STRUCTURED_IMPORT',
        },
      }),
    ).rejects.toThrow(/source_requirements_locator_page_positive|check constraint/i);
  });

  it('rolls the retire, successor, and audit event back when audit recording fails', async () => {
    const predecessor = await recorded(
      assessmentWrite(grandchildRequirementId, {
        applicability: 'APPLICABLE',
        rationale: null,
      }),
    );
    const failedAuditEventId = uuidv7();
    const audit = new AuditService(
      () => new Date(),
      () => failedAuditEventId,
    );
    const record = audit.record.bind(audit);
    vi.spyOn(audit, 'record').mockImplementation(async (transaction, event) => {
      await record(transaction, event);
      throw new Error('forced assessment audit failure');
    });
    const failingStore = new PrismaTailoringStore(prisma, audit);

    await expect(
      failingStore.recordAssessment(
        assessmentWrite(grandchildRequirementId, {
          applicability: 'UNDETERMINED',
          rationale: 'A failed audit must leave the prior decision current.',
          supersedesAssessmentId: predecessor.id,
        }),
      ),
    ).rejects.toThrow('forced assessment audit failure');

    const after = await store.assessmentHistory(organizationId, projectId, grandchildRequirementId);
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({ id: predecessor.id, supersededAt: null });
    expect(await prisma.activityEvent.findUnique({ where: { id: failedAuditEventId } })).toBeNull();
  });
});

describe('M2.3: NOT_APPLICABLE approval gate (direct-database and same-transaction audit)', () => {
  it('M2.3: NOT_APPLICABLE without rationale is rejected', async () => {
    await expect(
      prisma.tailoringAssessment.create({
        data: {
          id: uuidv7(),
          organizationId,
          projectId,
          sourceRequirementId: rootRequirementId,
          applicability: 'NOT_APPLICABLE',
          code: null,
          rationale: '   ',
          adjudicatedByPersonId: actorPersonId,
          supersedesAssessmentId: null,
        },
      }),
    ).rejects.toThrow(/rationale/i);
  });

  it('M2.3: direct database writers fail closed without approved request', async () => {
    await expect(
      prisma.tailoringAssessment.create({
        data: {
          id: uuidv7(),
          organizationId,
          projectId,
          sourceRequirementId: rootRequirementId,
          applicability: 'NOT_APPLICABLE',
          code: null,
          rationale: 'Direct write without request must be rejected by trigger.',
          adjudicatedByPersonId: actorPersonId,
          supersedesAssessmentId: null,
        },
      }),
    ).rejects.toThrow(/applicability_request_id|NOT_APPLICABLE requires/i);
  });

  it('M2.3: same-transaction ActivityEvent is required for an applicability request', async () => {
    const rationale = 'A direct request must carry its audit event in the same transaction.';
    const payloadDigest = createHash('sha256')
      .update(
        canonicalNotApplicablePayload({
          tailoringSchemeId,
          code: null,
          rationale,
          supersedesAssessmentId: null,
        }),
        'utf8',
      )
      .digest('hex');

    await expect(
      prisma.tailoringApplicabilityRequest.create({
        data: {
          id: uuidv7(),
          organizationId,
          projectId,
          sourceRequirementId: rootRequirementId,
          proposedApplicability: 'NOT_APPLICABLE',
          proposedTailoringSchemeId: tailoringSchemeId,
          proposedCode: null,
          proposedRationale: rationale,
          supersedesAssessmentId: null,
          payloadDigest,
          requesterPersonId: actorPersonId,
          requesterSessionId: actorSessionId,
        },
      }),
    ).rejects.toThrow(
      /tailoring_applicability_requests requires a same-transaction ActivityEvent/i,
    );
  });

  it('M2.3: an applicability request audit must name the exact requester', async () => {
    const requestId = uuidv7();
    const rationale = 'A same-transaction event from another person is not attributable audit.';
    const payloadDigest = createHash('sha256')
      .update(
        canonicalNotApplicablePayload({
          tailoringSchemeId,
          code: null,
          rationale,
          supersedesAssessmentId: null,
        }),
        'utf8',
      )
      .digest('hex');

    await expect(
      prisma.$transaction(async (transaction) => {
        await transaction.tailoringApplicabilityRequest.create({
          data: {
            id: requestId,
            organizationId,
            projectId,
            sourceRequirementId: rootRequirementId,
            proposedApplicability: 'NOT_APPLICABLE',
            proposedTailoringSchemeId: tailoringSchemeId,
            proposedCode: null,
            proposedRationale: rationale,
            supersedesAssessmentId: null,
            payloadDigest,
            requesterPersonId: actorPersonId,
            requesterSessionId: null,
          },
        });
        await transaction.activityEvent.create({
          data: {
            id: uuidv7(),
            organizationId,
            actorPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
            actorSessionId: null,
            assistantRunId: null,
            action: 'tailoring.applicability.request',
            objectType: 'TailoringApplicabilityRequest',
            objectId: requestId,
            summary: 'Wrong actor request audit fixture.',
            details: {},
            correlationId: randomUUID(),
            occurredAt: new Date(),
          },
        });
      }),
    ).rejects.toThrow(/same-transaction ActivityEvent/i);
  });

  it('M2.3: an applicability request audit must name the exact requester session', async () => {
    const requestId = uuidv7();
    const rationale = 'A sessionless event cannot attest a session-bound request.';
    const payloadDigest = createHash('sha256')
      .update(
        canonicalNotApplicablePayload({
          tailoringSchemeId,
          code: null,
          rationale,
          supersedesAssessmentId: null,
        }),
        'utf8',
      )
      .digest('hex');

    await expect(
      prisma.$transaction(async (transaction) => {
        await transaction.tailoringApplicabilityRequest.create({
          data: {
            id: requestId,
            organizationId,
            projectId,
            sourceRequirementId: rootRequirementId,
            proposedApplicability: 'NOT_APPLICABLE',
            proposedTailoringSchemeId: tailoringSchemeId,
            proposedCode: null,
            proposedRationale: rationale,
            supersedesAssessmentId: null,
            payloadDigest,
            requesterPersonId: actorPersonId,
            requesterSessionId: actorSessionId,
          },
        });
        await transaction.activityEvent.create({
          data: {
            id: uuidv7(),
            organizationId,
            actorPersonId,
            actorSessionId: null,
            assistantRunId: null,
            action: 'tailoring.applicability.request',
            objectType: 'TailoringApplicabilityRequest',
            objectId: requestId,
            summary: 'Wrong session request audit fixture.',
            details: {},
            correlationId: randomUUID(),
            occurredAt: new Date(),
          },
        });
      }),
    ).rejects.toThrow(/same-transaction ActivityEvent/i);
  });

  it('M2.3: same-transaction ActivityEvent is required for an applicability approval', async () => {
    const request = await createNotApplicableRequest(
      rootRequirementId,
      'A direct approval must carry its audit event in the same transaction.',
    );

    await expect(
      prisma.tailoringApplicabilityApproval.create({
        data: {
          id: uuidv7(),
          organizationId,
          requestId: request.id,
          approverPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
          approverSessionId: null,
        },
      }),
    ).rejects.toThrow(
      /tailoring_applicability_approvals requires a same-transaction ActivityEvent/i,
    );
  });

  it('M2.3: an applicability approval audit must name the exact approver', async () => {
    const request = await createNotApplicableRequest(
      rootRequirementId,
      'An approval event from another person is not attributable audit.',
    );
    const approvalId = uuidv7();

    await expect(
      prisma.$transaction(async (transaction) => {
        await transaction.tailoringApplicabilityApproval.create({
          data: {
            id: approvalId,
            organizationId,
            requestId: request.id,
            approverPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
            approverSessionId: null,
          },
        });
        await transaction.activityEvent.create({
          data: {
            id: uuidv7(),
            organizationId,
            actorPersonId,
            actorSessionId: actorSessionId,
            assistantRunId: null,
            action: 'tailoring.applicability.approve',
            objectType: 'TailoringApplicabilityApproval',
            objectId: approvalId,
            summary: 'Wrong actor approval audit fixture.',
            details: { requestId: request.id },
            correlationId: randomUUID(),
            occurredAt: new Date(),
          },
        });
      }),
    ).rejects.toThrow(/same-transaction ActivityEvent/i);
  });

  it('M2.3: same-transaction ActivityEvent is required for N/A assessment', async () => {
    const rationale = 'Direct DB path must still write audit in the same transaction.';
    const request = await createNotApplicableRequest(rootRequirementId, rationale);
    await approveNotApplicableRequest(request.id);

    await expect(
      prisma.tailoringAssessment.create({
        data: {
          id: request.id,
          organizationId,
          projectId,
          sourceRequirementId: rootRequirementId,
          applicability: 'NOT_APPLICABLE',
          tailoringSchemeId,
          code: null,
          rationale,
          adjudicatedByPersonId: actorPersonId,
          supersedesAssessmentId: null,
          applicabilityRequestId: request.id,
        },
      }),
    ).rejects.toThrow(/activity.event|same.transaction|audit/i);
  });

  it('M2.3: an N/A assessment audit must name the exact adjudicator', async () => {
    const rationale = 'A different audit actor cannot attest the final N/A adjudication.';
    const request = await createNotApplicableRequest(rootRequirementId, rationale);
    await approveNotApplicableRequest(request.id);

    await expect(
      prisma.$transaction(async (transaction) => {
        await transaction.tailoringAssessment.create({
          data: {
            id: request.id,
            organizationId,
            projectId,
            sourceRequirementId: rootRequirementId,
            applicability: 'NOT_APPLICABLE',
            tailoringSchemeId,
            code: null,
            rationale,
            adjudicatedByPersonId: actorPersonId,
            supersedesAssessmentId: null,
            applicabilityRequestId: request.id,
          },
        });
        await transaction.activityEvent.create({
          data: {
            id: uuidv7(),
            organizationId,
            actorPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
            actorSessionId: null,
            assistantRunId: null,
            action: 'tailoring.assessments.record',
            objectType: 'TailoringAssessment',
            objectId: request.id,
            summary: 'Wrong actor assessment audit fixture.',
            details: {},
            correlationId: randomUUID(),
            occurredAt: new Date(),
          },
        });
      }),
    ).rejects.toThrow(/same-transaction ActivityEvent/i);
  });

  it('M2.3: NOT_APPLICABLE without an independent eligible approver is rejected', async () => {
    const rationale = 'Must have independent QE approval.';
    const request = await createNotApplicableRequest(rootRequirementId, rationale);

    await expect(
      prisma.tailoringAssessment.create({
        data: {
          id: request.id,
          organizationId,
          projectId,
          sourceRequirementId: rootRequirementId,
          applicability: 'NOT_APPLICABLE',
          tailoringSchemeId,
          code: null,
          rationale,
          adjudicatedByPersonId: actorPersonId,
          supersedesAssessmentId: null,
          applicabilityRequestId: request.id,
        },
      }),
    ).rejects.toThrow(/approv|QUALITY_ENGINEER|applicability.request/i);
  });

  it('M2.3: self-approval and an ineligible approver are rejected by the database', async () => {
    const selfApprovalRequest = await createNotApplicableRequest(
      rootRequirementId,
      'Self-approval must be rejected.',
    );
    await expect(
      prisma.tailoringApplicabilityApproval.create({
        data: {
          id: uuidv7(),
          organizationId,
          requestId: selfApprovalRequest.id,
          approverPersonId: actorPersonId,
          approverSessionId: actorSessionId,
        },
      }),
    ).rejects.toThrow(/self-approval/i);

    const ineligibleRequest = await createNotApplicableRequest(
      rootRequirementId,
      'A non-QE approver must be rejected.',
    );
    await expect(
      prisma.tailoringApplicabilityApproval.create({
        data: {
          id: uuidv7(),
          organizationId,
          requestId: ineligibleRequest.id,
          approverPersonId: SYNTHETIC_ROLE_PEOPLE.MANUFACTURING_ENGINEER.personId,
          approverSessionId: null,
        },
      }),
    ).rejects.toThrow(/QUALITY_ENGINEER/i);
  });

  it('M2.3: only the original requester can record the approved N/A assessment', async () => {
    const rationale = 'The requester must remain the final accountable adjudicator.';
    const request = await createNotApplicableRequest(rootRequirementId, rationale);
    await approveNotApplicableRequest(request.id);

    await expect(
      prisma.tailoringAssessment.create({
        data: {
          id: request.id,
          organizationId,
          projectId,
          sourceRequirementId: rootRequirementId,
          applicability: 'NOT_APPLICABLE',
          tailoringSchemeId,
          code: null,
          rationale,
          adjudicatedByPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
          supersedesAssessmentId: null,
          applicabilityRequestId: request.id,
        },
      }),
    ).rejects.toThrow(/original requester/i);
  });

  it('M2.3: an approved exact request is consumed once by its requester', async () => {
    const rationale = 'The optional subsystem is outside this project boundary.';
    const request = await createNotApplicableRequest(rootRequirementId, rationale);
    await approveNotApplicableRequest(request.id);

    const result = await store.recordAssessment(
      assessmentWrite(rootRequirementId, {
        applicability: 'NOT_APPLICABLE',
        rationale,
        applicabilityRequestId: request.id,
      }),
    );
    expect(result.kind).toBe('RECORDED');
    if (result.kind !== 'RECORDED') {
      throw new Error(`Expected approved N/A assessment to record, got ${result.kind}.`);
    }
    recordedAssessmentIds.push(result.assessment.id);
    expect(result.assessment).toMatchObject({
      id: request.id,
      applicabilityRequestId: request.id,
      adjudicatedByPersonId: actorPersonId,
    });
    await expect(
      prisma.activityEvent.findFirst({
        where: {
          organizationId,
          action: 'tailoring.assessments.record',
          objectId: request.id,
        },
      }),
    ).resolves.not.toBeNull();

    await expect(
      prisma.tailoringAssessment.create({
        data: {
          id: request.id,
          organizationId,
          projectId,
          sourceRequirementId: rootRequirementId,
          applicability: 'NOT_APPLICABLE',
          tailoringSchemeId,
          code: null,
          rationale,
          adjudicatedByPersonId: actorPersonId,
          supersedesAssessmentId: null,
          applicabilityRequestId: request.id,
        },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });
});

describe('M2.3: a compound clause decomposes to a parent and children with inherited applicability', () => {
  it('M2.3: a compound clause decomposes to a parent and children with inherited applicability', async () => {
    const rationale = 'The compound synthetic clause is out of scope.';
    const request = await createNotApplicableRequest(inheritanceRootRequirementId, rationale);
    await approveNotApplicableRequest(request.id);
    const parentAssessment = await recorded(
      assessmentWrite(inheritanceRootRequirementId, {
        applicability: 'NOT_APPLICABLE',
        rationale,
        applicabilityRequestId: request.id,
      }),
    );

    const matrix = await store.matrix(organizationId, { projectId, requirementSetId });
    const rootRow = matrix.find((row) => row.requirement.id === inheritanceRootRequirementId);
    const childRow = matrix.find((row) => row.requirement.id === inheritanceChildRequirementId);
    const grandRow = matrix.find(
      (row) => row.requirement.id === inheritanceGrandchildRequirementId,
    );

    expect(rootRow?.requirement.parentId).toBeNull();
    expect(childRow?.requirement.parentId).toBe(inheritanceRootRequirementId);
    expect(grandRow?.requirement.parentId).toBe(inheritanceChildRequirementId);

    // Parent is explicit
    expect(rootRow?.requirementStatus.applicability).toMatchObject({
      value: 'NOT_APPLICABLE',
      source: 'EXPLICIT',
      assessmentId: parentAssessment.id,
      inheritedFromRequirementId: null,
      approverPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
    });

    // Child inherits from nearest explicit ancestor
    expect(childRow?.requirementStatus.applicability).toMatchObject({
      value: 'NOT_APPLICABLE',
      source: 'INHERITED',
      assessmentId: parentAssessment.id,
      inheritedFromRequirementId: inheritanceRootRequirementId,
      approverPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
    });

    // Grandchild also inherits transitively
    expect(grandRow?.requirementStatus.applicability).toMatchObject({
      value: 'NOT_APPLICABLE',
      source: 'INHERITED',
      assessmentId: parentAssessment.id,
      inheritedFromRequirementId: inheritanceRootRequirementId,
      approverPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
    });
  });
});

describe('M2.3: a child can retain an explicit applicability override when the parent changes', () => {
  it('M2.3: a child can retain an explicit applicability override when the parent changes', async () => {
    const parentFirst = await recorded(
      assessmentWrite(overrideRootRequirementId, {
        applicability: 'APPLICABLE',
        rationale: 'Initial parent scope.',
      }),
    );

    const childRationale = 'Child subsystem is out of scope for this project.';
    const childRequest = await createNotApplicableRequest(
      overrideChildRequirementId,
      childRationale,
    );
    await approveNotApplicableRequest(childRequest.id);
    const childExplicit = await recorded(
      assessmentWrite(overrideChildRequirementId, {
        applicability: 'NOT_APPLICABLE',
        rationale: childRationale,
        applicabilityRequestId: childRequest.id,
      }),
    );

    const parentSecond = await recorded(
      assessmentWrite(overrideRootRequirementId, {
        applicability: 'UNDETERMINED',
        rationale: 'Parent scope was reopened without changing the child decision.',
        supersedesAssessmentId: parentFirst.id,
      }),
    );

    const matrix = await store.matrix(organizationId, { projectId, requirementSetId });
    const childRow = matrix.find((row) => row.requirement.id === overrideChildRequirementId);

    expect(childRow?.requirementStatus.applicability).toMatchObject({
      value: 'NOT_APPLICABLE',
      source: 'EXPLICIT',
      assessmentId: childExplicit.id,
      inheritedFromRequirementId: null,
      approverPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
    });

    const rootRow = matrix.find((row) => row.requirement.id === overrideRootRequirementId);
    expect(rootRow?.requirementStatus.applicability).toMatchObject({
      value: 'UNDETERMINED',
      source: 'EXPLICIT',
      assessmentId: parentSecond.id,
    });
  });
});

describe('M2.3: the four status dimensions move independently', () => {
  it('M2.3: the four status dimensions move independently', async () => {
    await recorded(
      assessmentWrite(independentAxesRequirementId, {
        applicability: 'APPLICABLE',
        rationale: 'The requirement applies.',
      }),
    );

    const impl = await store.recordStatusAxis({
      organizationId,
      actorPersonId,
      actorSessionId,
      request: {
        projectId,
        sourceRequirementId: independentAxesRequirementId,
        axis: 'IMPLEMENTATION',
        status: 'PLANNED',
        rationale: 'Work package scheduled.',
        supersedesAxisVersionId: null,
      },
    });
    expect(impl.kind).toBe('RECORDED');
    if (impl.kind !== 'RECORDED') {
      throw new Error(`Expected implementation status to record, got ${impl.kind}.`);
    }
    recordedStatusAxisIds.push(impl.axis.id);

    const verif = await store.recordStatusAxis({
      organizationId,
      actorPersonId,
      actorSessionId,
      request: {
        projectId,
        sourceRequirementId: independentAxesRequirementId,
        axis: 'VERIFICATION',
        status: 'PENDING',
        rationale: 'Test procedure in review.',
        supersedesAxisVersionId: null,
      },
    });
    expect(verif.kind).toBe('RECORDED');
    if (verif.kind !== 'RECORDED') {
      throw new Error(`Expected verification status to record, got ${verif.kind}.`);
    }
    recordedStatusAxisIds.push(verif.axis.id);

    const evid = await store.recordStatusAxis({
      organizationId,
      actorPersonId,
      actorSessionId,
      request: {
        projectId,
        sourceRequirementId: independentAxesRequirementId,
        axis: 'EVIDENCE',
        status: 'MISSING',
        rationale: 'Awaiting supplier report.',
        supersedesAxisVersionId: null,
      },
    });
    expect(evid.kind).toBe('RECORDED');
    if (evid.kind !== 'RECORDED') {
      throw new Error(`Expected evidence status to record, got ${evid.kind}.`);
    }
    recordedStatusAxisIds.push(evid.axis.id);

    const impl2 = await store.recordStatusAxis({
      organizationId,
      actorPersonId,
      actorSessionId,
      request: {
        projectId,
        sourceRequirementId: independentAxesRequirementId,
        axis: 'IMPLEMENTATION',
        status: 'IMPLEMENTED',
        rationale: 'Implementation complete.',
        supersedesAxisVersionId: impl.axis.id,
      },
    });
    expect(impl2.kind).toBe('RECORDED');
    if (impl2.kind !== 'RECORDED') {
      throw new Error(`Expected implementation status to supersede, got ${impl2.kind}.`);
    }
    recordedStatusAxisIds.push(impl2.axis.id);

    const matrix = await store.matrix(organizationId, { projectId, requirementSetId });
    const row = matrix.find(
      (candidate) => candidate.requirement.id === independentAxesRequirementId,
    );
    if (!row) {
      throw new Error('The independent-axis requirement was missing from the matrix.');
    }

    expect(row.requirementStatus.implementation).toMatchObject({
      status: 'IMPLEMENTED',
      axisVersionId: impl2.axis.id,
    });
    expect(row.requirementStatus.verification).toMatchObject({
      status: 'PENDING',
      axisVersionId: verif.axis.id,
    });
    expect(row.requirementStatus.evidence).toMatchObject({
      status: 'MISSING',
      axisVersionId: evid.axis.id,
    });
    expect(row.requirementStatus.applicability).toMatchObject({
      value: 'APPLICABLE',
      source: 'EXPLICIT',
    });

    const implHist = await store.statusAxisHistory(organizationId, {
      projectId,
      sourceRequirementId: independentAxesRequirementId,
      axis: 'IMPLEMENTATION',
    });
    const verifHist = await store.statusAxisHistory(organizationId, {
      projectId,
      sourceRequirementId: independentAxesRequirementId,
      axis: 'VERIFICATION',
    });
    const evidenceHist = await store.statusAxisHistory(organizationId, {
      projectId,
      sourceRequirementId: independentAxesRequirementId,
      axis: 'EVIDENCE',
    });
    expect(implHist.map((axis) => axis.id)).toEqual([impl.axis.id, impl2.axis.id]);
    expect(verifHist.map((axis) => axis.id)).toEqual([verif.axis.id]);
    expect(evidenceHist.map((axis) => axis.id)).toEqual([evid.axis.id]);

    await expect(
      prisma.requirementStatusAxisRecord.update({
        where: { id: verif.axis.id },
        data: { rationale: 'A direct rewrite must fail.' },
      }),
    ).rejects.toThrow(/immutable/i);

    await expect(
      prisma.requirementStatusAxisRecord.create({
        data: {
          id: uuidv7(),
          organizationId,
          projectId,
          sourceRequirementId: inheritanceChildRequirementId,
          axis: 'IMPLEMENTATION',
          status: 'NOT_PLANNED',
          rationale: 'A direct writer omitted the required audit event.',
          recordedByPersonId: actorPersonId,
        },
      }),
    ).rejects.toThrow(/same-transaction ActivityEvent/i);

    await expect(
      prisma.requirementStatusAxisRecord.create({
        data: {
          id: uuidv7(),
          organizationId,
          projectId,
          sourceRequirementId: independentAxesRequirementId,
          axis: 'IMPLEMENTATION',
          status: 'PLANNED',
          rationale: 'A second current implementation row must fail.',
          recordedByPersonId: actorPersonId,
        },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });

    await expect(
      prisma.requirementStatusAxisRecord.create({
        data: {
          id: uuidv7(),
          organizationId,
          projectId,
          sourceRequirementId: inheritanceGrandchildRequirementId,
          axis: 'IMPLEMENTATION',
          status: 'IMPLEMENTED',
          rationale: 'A supersession cannot cross requirement cells.',
          recordedByPersonId: actorPersonId,
          supersedesAxisVersionId: impl2.axis.id,
        },
      }),
    ).rejects.toMatchObject({ code: 'P2003' });
  });
});
