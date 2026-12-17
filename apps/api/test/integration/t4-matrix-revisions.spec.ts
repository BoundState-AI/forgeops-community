// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';

import { createHash, randomUUID } from 'node:crypto';

import {
  MatrixRevisionSchema,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_ROLE_PEOPLE,
} from '@forgeops/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { v7 as uuidv7 } from 'uuid';

import { type Prisma, PrismaService } from '../../src/infrastructure/database/prisma.service';
import { AuditService } from '../../src/audit/audit.service';
import { PrismaTailoringStore } from '../../src/tailoring/prisma-tailoring.store';
import {
  MATRIX_REVISION_ARTIFACT_RENDERER_VERSION,
  renderClosureReportDocx,
  renderMatrixRevisionCsv,
  renderMatrixRevisionXlsx,
  sha256Hex,
} from '../../src/tailoring/matrix-revision-artifacts';
import { deleteWorkItemsForTest } from './work-item-test-cleanup';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const organizationId = SYNTHETIC_ORGANIZATION_ID;
const actorPersonId = SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId;
const matrixRevisionFormat = 'forgeops.matrix-revision/v1';
const frozenAuditAction = 'tailoring.matrix_revisions.frozen';

const projectId = uuidv7();
const sourceDocumentId = uuidv7();
const sourceDocumentRevisionId = uuidv7();
const evidenceDocumentId = uuidv7();
const evidenceDocumentRevisionId = uuidv7();
const requirementSetId = uuidv7();
const tailoringSchemeId = uuidv7();
const tailoringCodeId = 'T4-OPEN-GAP';
const gapWorkItemId = uuidv7();

const requirements = {
  codeFree: uuidv7(),
  openGap: uuidv7(),
  undecided: uuidv7(),
} as const;

const assessments = {
  codeFree: uuidv7(),
  openGap: uuidv7(),
} as const;

const evidenceLinkId = uuidv7();
const gapId = uuidv7();
const gapWorkItemLinkId = uuidv7();

interface FrozenMatrixSnapshot {
  format: string;
  context: {
    organizationId: string;
    project: { id: string; name: string };
    requirementSet: { id: string; requirementCount: number };
    sourceDocumentRevision: { id: string; contentHashDigest: string };
  };
  requirements: Array<{
    id: string;
    sourceTag: string;
    verbatimText: string;
    assessment: unknown;
  }>;
}

interface MatrixRevisionMaterialization {
  sourceDocumentRevisionId: string;
  snapshot: FrozenMatrixSnapshot;
  sha256: string;
}

let prisma: PrismaService;
let programId: string;
let initialized = false;
let nextWorkItemSequence = 1_800_000_000 + Math.floor(Math.random() * 100_000_000);

const persistedMatrixRevisionIds: string[] = [];
const persistedAuditObjectIds: string[] = [];

async function materialize(): Promise<MatrixRevisionMaterialization> {
  const rows = await prisma.$queryRaw<MatrixRevisionMaterialization[]>`
    SELECT
      source_document_revision_id AS "sourceDocumentRevisionId",
      snapshot,
      sha256
    FROM forgeops_matrix_revision_materialization(
      ${organizationId}::uuid,
      ${projectId}::uuid,
      ${requirementSetId}::uuid
    )
  `;

  const materialization = rows[0];
  if (!materialization) {
    throw new Error('Expected the T4 direct-write fixture to materialize one matrix revision.');
  }

  return materialization;
}

interface RevisionOverrides {
  sourceDocumentRevisionId?: string;
  snapshot?: FrozenMatrixSnapshot;
  sha256?: string;
  includeArtifacts?: boolean;
}

async function insertDirectRevision(
  transaction: Prisma.TransactionClient,
  matrixRevisionId: string,
  materialization: MatrixRevisionMaterialization,
  overrides: RevisionOverrides = {},
) {
  await transaction.$executeRaw`
    INSERT INTO matrix_revisions (
      matrix_revision_id,
      organization_id,
      project_id,
      requirement_set_id,
      source_document_revision_id,
      snapshot_format_version,
      snapshot,
      snapshot_sha256,
      captured_by_person_id,
      captured_session_id
    ) VALUES (
      ${matrixRevisionId}::uuid,
      ${organizationId}::uuid,
      ${projectId}::uuid,
      ${requirementSetId}::uuid,
      ${overrides.sourceDocumentRevisionId ?? materialization.sourceDocumentRevisionId}::uuid,
      ${matrixRevisionFormat},
      ${JSON.stringify(overrides.snapshot ?? materialization.snapshot)}::jsonb,
      ${overrides.sha256 ?? materialization.sha256}::char(64),
      ${actorPersonId}::uuid,
      NULL
    )
  `;

  if (overrides.includeArtifacts === false) {
    return;
  }

  // The application renderer is the trusted generation boundary. Direct
  // invariant fixtures therefore use the same frozen snapshot and renderer,
  // rather than proving only that a random blob can carry a valid digest.
  const capturedAtRows = await transaction.$queryRaw<{ capturedAt: Date }[]>`
    SELECT transaction_timestamp() AS "capturedAt"
  `;
  const capturedAt = capturedAtRows[0]?.capturedAt;
  if (capturedAt === undefined) {
    throw new Error('Expected PostgreSQL to return the direct fixture capture time.');
  }
  const revisionForArtifacts = MatrixRevisionSchema.parse({
    id: matrixRevisionId,
    organizationId,
    projectId,
    requirementSetId,
    sourceDocumentRevisionId:
      overrides.sourceDocumentRevisionId ?? materialization.sourceDocumentRevisionId,
    snapshotFormatVersion: matrixRevisionFormat,
    snapshot: overrides.snapshot ?? materialization.snapshot,
    snapshotSha256: overrides.sha256 ?? materialization.sha256,
    capturedByPersonId: actorPersonId,
    capturedAt: capturedAt.toISOString(),
    artifacts: [],
  });
  for (const [format, content] of [
    ['CSV', renderMatrixRevisionCsv(revisionForArtifacts)],
    ['XLSX', renderMatrixRevisionXlsx(revisionForArtifacts)],
    ['DOCX', renderClosureReportDocx(revisionForArtifacts)],
  ] as const) {
    const digest = sha256Hex(content);
    await transaction.$executeRaw`
      INSERT INTO matrix_revision_artifacts (
        matrix_revision_artifact_id,
        organization_id,
        matrix_revision_id,
        format,
        content,
        content_sha256,
        renderer_version
      ) VALUES (
        ${uuidv7()}::uuid,
        ${organizationId}::uuid,
        ${matrixRevisionId}::uuid,
        ${format}::"MatrixRevisionArtifactFormat",
        ${content},
        ${digest}::char(64),
        ${MATRIX_REVISION_ARTIFACT_RENDERER_VERSION}
      )
    `;
  }
}

async function recordFreezeAudit(
  transaction: Prisma.TransactionClient,
  matrixRevisionId: string,
  action = frozenAuditAction,
) {
  await transaction.activityEvent.create({
    data: {
      id: uuidv7(),
      organizationId,
      actorPersonId,
      actorSessionId: null,
      action,
      objectType: 'MatrixRevision',
      objectId: matrixRevisionId,
      correlationId: `t4-matrix-${randomUUID().slice(0, 8)}`,
      summary: 'Synthetic audit record for direct matrix-revision invariant coverage.',
      details: { fixture: 't4-matrix-revisions' },
    },
  });
}

async function insertAuditedRevision(matrixRevisionId = uuidv7()) {
  const currentMaterialization = await materialize();

  await prisma.$transaction(async (transaction) => {
    await insertDirectRevision(transaction, matrixRevisionId, currentMaterialization);
    // The database constraint is deferred, so this deliberately proves the
    // audit can follow the immutable row while still sharing its transaction.
    await recordFreezeAudit(transaction, matrixRevisionId);
  });

  persistedMatrixRevisionIds.push(matrixRevisionId);
  persistedAuditObjectIds.push(matrixRevisionId);
  return { matrixRevisionId, materialization: currentMaterialization };
}

function currentRequirement(
  snapshot: FrozenMatrixSnapshot,
  sourceRequirementId: string,
): FrozenMatrixSnapshot['requirements'][number] {
  const requirement = snapshot.requirements.find(
    (candidate) => candidate.id === sourceRequirementId,
  );
  if (!requirement) {
    throw new Error(`Expected frozen requirement ${sourceRequirementId}.`);
  }

  return requirement;
}

beforeAll(async () => {
  prisma = new PrismaService();
  const existingProgram = await prisma.program.findFirstOrThrow({ where: { organizationId } });
  programId = existingProgram.id;

  await prisma.project.create({
    data: {
      id: projectId,
      organizationId,
      programId,
      name: `T4 Matrix Revisions ${randomUUID().slice(0, 8)}`,
      description: 'Isolated direct-write fixture for truthful frozen matrix reports.',
    },
  });

  await prisma.document.create({
    data: {
      id: sourceDocumentId,
      organizationId,
      documentNumber: `T4-MATRIX-SOURCE-${randomUUID().slice(0, 8)}`,
      title: 'Synthetic frozen matrix source',
    },
  });
  await prisma.documentRevision.create({
    data: {
      id: sourceDocumentRevisionId,
      organizationId,
      documentId: sourceDocumentId,
      revisionLabel: 'A',
      contentHashAlgorithm: 'SHA-256',
      contentHashDigest: 'a'.repeat(64),
      authoredByPersonId: actorPersonId,
    },
  });
  for (const state of ['UNDER_REVIEW', 'APPROVED', 'RELEASED'] as const) {
    await prisma.documentRevision.update({
      where: { id: sourceDocumentRevisionId },
      data: { state },
    });
  }

  await prisma.document.create({
    data: {
      id: evidenceDocumentId,
      organizationId,
      documentNumber: `T4-MATRIX-EVIDENCE-${randomUUID().slice(0, 8)}`,
      title: 'Synthetic released evidence artifact',
    },
  });
  await prisma.documentRevision.create({
    data: {
      id: evidenceDocumentRevisionId,
      organizationId,
      documentId: evidenceDocumentId,
      revisionLabel: 'A',
      contentHashAlgorithm: 'SHA-256',
      contentHashDigest: 'b'.repeat(64),
      authoredByPersonId: actorPersonId,
    },
  });
  for (const state of ['UNDER_REVIEW', 'APPROVED', 'RELEASED'] as const) {
    await prisma.documentRevision.update({
      where: { id: evidenceDocumentRevisionId },
      data: { state },
    });
  }

  await prisma.requirementSet.create({
    data: {
      id: requirementSetId,
      organizationId,
      documentRevisionId: sourceDocumentRevisionId,
      sourceFileSha256: randomUUID().replaceAll('-', '').padEnd(64, '0').slice(0, 64),
      sourceFileName: 't4-matrix-revisions.csv',
      importedByPersonId: actorPersonId,
      requirementCount: Object.keys(requirements).length,
    },
  });
  await prisma.sourceRequirement.createMany({
    data: [
      {
        id: requirements.codeFree,
        organizationId,
        requirementSetId,
        documentRevisionId: sourceDocumentRevisionId,
        sourceTag: 'T4-CODE-FREE',
        verbatimText: 'A code-free historical assessment remains truthful snapshot input.',
        sourceModality: 'shall',
        locatorPage: 1,
        locatorSection: 'T4.1',
        locatorAdditional: {},
        parentId: null,
        ordinal: 0,
        provenance: 'STRUCTURED_IMPORT',
      },
      {
        id: requirements.openGap,
        organizationId,
        requirementSetId,
        documentRevisionId: sourceDocumentRevisionId,
        sourceTag: 'T4-OPEN-GAP',
        verbatimText: 'A governed open gap needs released evidence and a typed closure action.',
        sourceModality: 'shall',
        locatorPage: 2,
        locatorSection: 'T4.2',
        locatorAdditional: {},
        parentId: null,
        ordinal: 1,
        provenance: 'STRUCTURED_IMPORT',
      },
      {
        id: requirements.undecided,
        organizationId,
        requirementSetId,
        documentRevisionId: sourceDocumentRevisionId,
        sourceTag: 'T4-UNDECIDED',
        verbatimText: 'An undecided requirement is a truthful frozen status, not an omission.',
        sourceModality: 'shall',
        locatorPage: 3,
        locatorSection: 'T4.3',
        locatorAdditional: {},
        parentId: null,
        ordinal: 2,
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
        name: 'T4 direct-write vocabulary',
        description: 'A governed code set for matrix revision materialization.',
        isActive: true,
      },
    });
    await transaction.tailoringCode.create({
      data: {
        id: uuidv7(),
        organizationId,
        tailoringSchemeId,
        codeId: tailoringCodeId,
        label: 'Open externally accepted gap',
        definition: 'Requires anchored evidence, a gap, and external acceptance before closure.',
        requiresRationale: true,
        requiresEvidence: true,
        countsAsGap: true,
        requiresExternalAcceptance: true,
        isTerminal: false,
      },
    });
  });

  await prisma.tailoringAssessment.create({
    data: {
      id: assessments.codeFree,
      organizationId,
      projectId,
      sourceRequirementId: requirements.codeFree,
      applicability: 'APPLICABLE',
      tailoringSchemeId: null,
      code: null,
      rationale: null,
      adjudicatedByPersonId: actorPersonId,
    },
  });

  const gapRationale = 'A human-authoritative condition remains open pending external acceptance.';
  await prisma.$transaction(async (transaction) => {
    await transaction.tailoringAssessment.create({
      data: {
        id: assessments.openGap,
        organizationId,
        projectId,
        sourceRequirementId: requirements.openGap,
        applicability: 'APPLICABLE',
        tailoringSchemeId,
        code: tailoringCodeId,
        rationale: gapRationale,
        adjudicatedByPersonId: actorPersonId,
      },
    });
    await transaction.tailoringEvidenceLink.create({
      data: {
        id: evidenceLinkId,
        organizationId,
        projectId,
        sourceRequirementId: requirements.openGap,
        tailoringAssessmentId: assessments.openGap,
        artifactDocumentRevisionId: evidenceDocumentRevisionId,
        summary: 'Released synthetic artifact anchors this open-gap assessment.',
        sourceLabel: 'Synthetic T4 evidence artifact A',
      },
    });
    await transaction.gap.create({
      data: {
        id: gapId,
        organizationId,
        projectId,
        sourceRequirementId: requirements.openGap,
        tailoringAssessmentId: assessments.openGap,
        condition: gapRationale,
        requiresExternalAcceptance: true,
      },
    });
  });

  const closureActionTitle = `T4 closure action ${randomUUID().slice(0, 8)}`;
  const closureActionSequence = nextWorkItemSequence++;
  await prisma.workItem.create({
    data: {
      id: gapWorkItemId,
      organizationId,
      displayId: `WORK-${String(closureActionSequence).padStart(6, '0')}`,
      sequenceNumber: closureActionSequence,
      title: closureActionTitle,
      normalizedTitle: closureActionTitle.toLowerCase(),
      description: 'Synthetic DRAFT closure action included in the frozen matrix status report.',
      type: 'ACTION',
      state: 'DRAFT',
      projectId,
      requesterPersonId: actorPersonId,
      requestedDate: new Date(),
    },
  });
  await prisma.gapWorkItem.create({
    data: {
      id: gapWorkItemLinkId,
      organizationId,
      projectId,
      gapId,
      workItemId: gapWorkItemId,
      linkType: 'CLOSURE_ACTION',
    },
  });

  initialized = true;
});

afterAll(async () => {
  try {
    if (!initialized) {
      return;
    }

    // This fixture deliberately proves immutability, so cleanup must suppress
    // guards only within this transaction. A failed cleanup rolls the ALTERs
    // back as well and cannot leave another suite unprotected.
    await prisma.$transaction(async (transaction) => {
      const immutableTriggers = [
        ['matrix_revisions', 'matrix_revisions_immutable'],
        ['matrix_revision_artifacts', 'matrix_revision_artifacts_immutable'],
        ['activity_events', 'activity_events_no_update_delete'],
        ['gap_work_items', 'gap_work_items_immutable'],
        ['gaps', 'gaps_no_delete'],
        ['tailoring_evidence_links', 'tailoring_evidence_links_immutable'],
        ['tailoring_assessments', 'tailoring_assessments_no_delete'],
        ['tailoring_codes', 'tailoring_codes_immutable'],
        ['source_requirements', 'source_requirements_no_delete'],
        ['tailoring_schemes', 'tailoring_schemes_immutable'],
      ] as const;

      for (const [table, trigger] of immutableTriggers) {
        await transaction.$executeRawUnsafe(`ALTER TABLE ${table} DISABLE TRIGGER ${trigger}`);
      }

      await transaction.$executeRaw`
        DELETE FROM matrix_revision_artifacts
        WHERE organization_id = ${organizationId}::uuid
          AND matrix_revision_id = ANY(${persistedMatrixRevisionIds}::uuid[])
      `;
      await transaction.$executeRaw`
        DELETE FROM matrix_revisions
        WHERE organization_id = ${organizationId}::uuid
          AND matrix_revision_id = ANY(${persistedMatrixRevisionIds}::uuid[])
      `;
      await transaction.activityEvent.deleteMany({
        where: {
          organizationId,
          objectId: { in: persistedAuditObjectIds },
        },
      });
      await transaction.gapWorkItem.deleteMany({ where: { organizationId, projectId, gapId } });
      await transaction.gap.deleteMany({ where: { organizationId, projectId, id: gapId } });
      await transaction.tailoringEvidenceLink.deleteMany({
        where: { organizationId, projectId, id: evidenceLinkId },
      });
      await transaction.tailoringAssessment.deleteMany({
        where: { organizationId, projectId, id: { in: Object.values(assessments) } },
      });
      await transaction.tailoringCode.deleteMany({ where: { organizationId, tailoringSchemeId } });
      await transaction.tailoringScheme.delete({ where: { id: tailoringSchemeId } });
      await transaction.sourceRequirement.deleteMany({
        where: { organizationId, requirementSetId },
      });

      for (const [table, trigger] of [...immutableTriggers].reverse()) {
        await transaction.$executeRawUnsafe(`ALTER TABLE ${table} ENABLE TRIGGER ${trigger}`);
      }
    });

    await deleteWorkItemsForTest(prisma, { id: gapWorkItemId });
    await prisma.requirementSet.delete({ where: { id: requirementSetId } });
    await prisma.$transaction(async (transaction) => {
      await transaction.$executeRawUnsafe(
        'ALTER TABLE document_revisions DISABLE TRIGGER document_revisions_no_released_delete',
      );
      await transaction.documentRevision.deleteMany({
        where: { id: { in: [sourceDocumentRevisionId, evidenceDocumentRevisionId] } },
      });
      await transaction.$executeRawUnsafe(
        'ALTER TABLE document_revisions ENABLE TRIGGER document_revisions_no_released_delete',
      );
    });
    await prisma.document.deleteMany({
      where: { id: { in: [sourceDocumentId, evidenceDocumentId] } },
    });
    await prisma.project.delete({ where: { id: projectId } });
  } finally {
    if (prisma) {
      await prisma.$disconnect();
    }
  }
});

describe('T4a: direct database invariants for frozen matrix revisions', () => {
  it('materializes a truthful status report with a code-free assessment, anchored open gap, DRAFT closure action, and undecided row', async () => {
    const materialization = await materialize();
    const { snapshot } = materialization;

    expect(materialization.sourceDocumentRevisionId).toBe(sourceDocumentRevisionId);
    expect(materialization.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(snapshot).toMatchObject({
      format: matrixRevisionFormat,
      context: {
        organizationId,
        project: { id: projectId },
        requirementSet: { id: requirementSetId, requirementCount: 3 },
        sourceDocumentRevision: {
          id: sourceDocumentRevisionId,
          contentHashDigest: 'a'.repeat(64),
        },
      },
    });
    expect(snapshot).not.toHaveProperty('complete');
    expect(snapshot.requirements.map((requirement) => requirement.id)).toEqual([
      requirements.codeFree,
      requirements.openGap,
      requirements.undecided,
    ]);

    expect(currentRequirement(snapshot, requirements.codeFree)).toMatchObject({
      sourceTag: 'T4-CODE-FREE',
      assessment: {
        id: assessments.codeFree,
        code: null,
        tailoringScheme: null,
        codeDefinition: null,
        evidence: [],
        gap: null,
      },
    });
    expect(currentRequirement(snapshot, requirements.openGap)).toMatchObject({
      sourceTag: 'T4-OPEN-GAP',
      assessment: {
        id: assessments.openGap,
        code: tailoringCodeId,
        codeDefinition: {
          id: tailoringCodeId,
          requiresEvidence: true,
          countsAsGap: true,
          requiresExternalAcceptance: true,
        },
        evidence: [
          {
            id: evidenceLinkId,
            artifact: {
              id: evidenceDocumentRevisionId,
              document: { id: evidenceDocumentId },
              contentHashDigest: 'b'.repeat(64),
            },
          },
        ],
        gap: {
          id: gapId,
          state: 'OPEN',
          closureActions: [
            {
              id: gapWorkItemLinkId,
              linkType: 'CLOSURE_ACTION',
              workItem: { id: gapWorkItemId, state: 'DRAFT', type: 'ACTION' },
            },
          ],
        },
      },
    });
    expect(currentRequirement(snapshot, requirements.undecided)).toMatchObject({
      sourceTag: 'T4-UNDECIDED',
      assessment: null,
    });

    const [databaseHash] = await prisma.$queryRaw<Array<{ sha256: string }>>`
      SELECT forgeops_matrix_revision_snapshot_sha256(
        ${JSON.stringify(snapshot)}::jsonb
      ) AS sha256
    `;
    expect(databaseHash?.sha256).toBe(materialization.sha256);
  });

  it('rejects direct forged, incomplete, source-mismatched, digest-mismatched, and stale report payloads', async () => {
    const baseline = await materialize();
    const forgedSnapshot: FrozenMatrixSnapshot = {
      ...baseline.snapshot,
      context: {
        ...baseline.snapshot.context,
        project: {
          ...baseline.snapshot.context.project,
          name: 'A direct writer tried to revise the governed project name.',
        },
      },
    };
    const incompleteSnapshot: FrozenMatrixSnapshot = {
      ...baseline.snapshot,
      requirements: baseline.snapshot.requirements.slice(0, -1),
    };

    await expect(
      prisma.$transaction((transaction) =>
        insertDirectRevision(transaction, uuidv7(), baseline, { snapshot: forgedSnapshot }),
      ),
    ).rejects.toThrow(/snapshot must exactly match the current governed matrix/i);
    await expect(
      prisma.$transaction((transaction) =>
        insertDirectRevision(transaction, uuidv7(), baseline, { snapshot: incompleteSnapshot }),
      ),
    ).rejects.toThrow(/snapshot must exactly match the current governed matrix/i);
    await expect(
      prisma.$transaction((transaction) =>
        insertDirectRevision(transaction, uuidv7(), baseline, {
          sourceDocumentRevisionId: evidenceDocumentRevisionId,
        }),
      ),
    ).rejects.toThrow(/source document revision must be the requirement set source revision/i);
    await expect(
      prisma.$transaction((transaction) =>
        insertDirectRevision(transaction, uuidv7(), baseline, { sha256: '0'.repeat(64) }),
      ),
    ).rejects.toThrow(/snapshot SHA-256 must exactly match/i);

    await prisma.project.update({
      where: { id: projectId },
      data: { name: `T4 Matrix Revisions changed ${randomUUID().slice(0, 8)}` },
    });
    await expect(
      prisma.$transaction((transaction) => insertDirectRevision(transaction, uuidv7(), baseline)),
    ).rejects.toThrow(/snapshot must exactly match the current governed matrix/i);
  });

  it('requires the exact freeze audit event in the same transaction while allowing a valid deferred pair', async () => {
    const baseline = await materialize();
    const missingAuditRevisionId = uuidv7();
    await expect(
      prisma.$transaction((transaction) =>
        insertDirectRevision(transaction, missingAuditRevisionId, baseline),
      ),
    ).rejects.toThrow(
      /requires ActivityEvent tailoring\.matrix_revisions\.frozen in the same transaction/i,
    );

    const priorAuditRevisionId = uuidv7();
    await prisma.$transaction(async (transaction) => {
      await recordFreezeAudit(transaction, priorAuditRevisionId);
    });
    persistedAuditObjectIds.push(priorAuditRevisionId);
    await expect(
      prisma.$transaction((transaction) =>
        insertDirectRevision(transaction, priorAuditRevisionId, baseline),
      ),
    ).rejects.toThrow(
      /requires ActivityEvent tailoring\.matrix_revisions\.frozen in the same transaction/i,
    );

    const { matrixRevisionId, materialization } = await insertAuditedRevision();
    const [persisted] = await prisma.$queryRaw<
      Array<{
        sourceDocumentRevisionId: string;
        snapshotSha256: string;
        revisionTransactionId: bigint;
        eventTransactionId: bigint;
      }>
    >`
      SELECT
        revision.source_document_revision_id AS "sourceDocumentRevisionId",
        revision.snapshot_sha256 AS "snapshotSha256",
        revision.transaction_id AS "revisionTransactionId",
        event.transaction_id AS "eventTransactionId"
      FROM matrix_revisions revision
      JOIN activity_events event
        ON event.organization_id = revision.organization_id
       AND event.object_id = revision.matrix_revision_id
      WHERE revision.matrix_revision_id = ${matrixRevisionId}::uuid
        AND event.action = ${frozenAuditAction}
    `;
    expect(persisted).toMatchObject({
      sourceDocumentRevisionId: materialization.sourceDocumentRevisionId,
      snapshotSha256: materialization.sha256,
      revisionTransactionId: expect.any(BigInt),
      eventTransactionId: expect.any(BigInt),
    });
    expect(persisted?.revisionTransactionId).toBe(persisted?.eventTransactionId);
  });

  it('makes every successfully frozen report immutable to direct UPDATE, DELETE, and TRUNCATE', async () => {
    const { matrixRevisionId } = await insertAuditedRevision();

    await expect(
      prisma.$executeRaw`
        UPDATE matrix_revisions
        SET snapshot_sha256 = ${'0'.repeat(64)}::char(64)
        WHERE matrix_revision_id = ${matrixRevisionId}::uuid
      `,
    ).rejects.toThrow(/MatrixRevision .* is immutable/i);
    await expect(
      prisma.$executeRaw`
        DELETE FROM matrix_revisions
        WHERE matrix_revision_id = ${matrixRevisionId}::uuid
      `,
    ).rejects.toThrow(/MatrixRevision .* is immutable/i);
    // PostgreSQL requires `CASCADE` once T4b's artifact child exists. The
    // child trigger refuses that cascade before either immutable history table
    // can be truncated; a direct `TRUNCATE matrix_revisions` is independently
    // refused by PostgreSQL's FK check.
    await expect(prisma.$executeRawUnsafe('TRUNCATE matrix_revisions CASCADE')).rejects.toThrow(
      /frozen matrix history and cannot be truncated|immutable MatrixRevision artifacts/i,
    );
  });

  it('requires exactly hashed CSV, XLSX, and DOCX bytes with the frozen revision', async () => {
    const { matrixRevisionId } = await insertAuditedRevision();
    const artifacts = await prisma.matrixRevisionArtifact.findMany({
      where: { organizationId, matrixRevisionId },
      orderBy: { format: 'asc' },
    });

    expect(artifacts.map((artifact) => artifact.format)).toEqual(['CSV', 'XLSX', 'DOCX']);
    for (const artifact of artifacts) {
      expect(artifact.rendererVersion).toBe(MATRIX_REVISION_ARTIFACT_RENDERER_VERSION);
      expect(createHash('sha256').update(artifact.content).digest('hex')).toBe(
        artifact.contentSha256,
      );
    }

    await expect(
      prisma.$executeRaw`
        INSERT INTO matrix_revision_artifacts (
          matrix_revision_artifact_id, organization_id, matrix_revision_id,
          format, content, content_sha256, renderer_version
        ) VALUES (
          ${uuidv7()}::uuid, ${organizationId}::uuid, ${matrixRevisionId}::uuid,
          ${'CSV'}::"MatrixRevisionArtifactFormat", ${Buffer.from('wrong digest')},
          ${'0'.repeat(64)}::char(64), ${'t4-direct-write-fixture/v1'}
        )
      `,
    ).rejects.toThrow(/content SHA-256 must exactly match the stored bytes/i);
    await expect(
      prisma.$executeRaw`
        INSERT INTO matrix_revision_artifacts (
          matrix_revision_artifact_id, organization_id, matrix_revision_id,
          format, content, content_sha256, renderer_version
        ) VALUES (
          ${uuidv7()}::uuid, ${organizationId}::uuid, ${matrixRevisionId}::uuid,
          ${'CSV'}::"MatrixRevisionArtifactFormat", ${Buffer.alloc(0)},
          ${createHash('sha256').update(Buffer.alloc(0)).digest('hex')}::char(64),
          ${'t4-direct-write-fixture/v1'}
        )
      `,
    ).rejects.toThrow(/artifact content cannot be empty/i);
    const lateContent = Buffer.from('valid hash but late attachment', 'utf8');
    await expect(
      prisma.$executeRaw`
        INSERT INTO matrix_revision_artifacts (
          matrix_revision_artifact_id, organization_id, matrix_revision_id,
          format, content, content_sha256, renderer_version
        ) VALUES (
          ${uuidv7()}::uuid, ${organizationId}::uuid, ${matrixRevisionId}::uuid,
          ${'CSV'}::"MatrixRevisionArtifactFormat", ${lateContent},
          ${sha256Hex(lateContent)}::char(64), ${MATRIX_REVISION_ARTIFACT_RENDERER_VERSION}
        )
      `,
    ).rejects.toThrow(/must be inserted in its MatrixRevision capture transaction/i);

    const csvArtifact = artifacts.find((artifact) => artifact.format === 'CSV');
    if (!csvArtifact) {
      throw new Error('Expected the synthetic T4 revision to have a CSV artifact.');
    }
    await expect(
      prisma.matrixRevisionArtifact.update({
        where: { id: csvArtifact.id },
        data: { rendererVersion: 'different-layout/v2' },
      }),
    ).rejects.toThrow(/MatrixRevisionArtifact .* is immutable/i);
    await expect(
      prisma.matrixRevisionArtifact.delete({ where: { id: csvArtifact.id } }),
    ).rejects.toThrow(/MatrixRevisionArtifact .* is immutable/i);
    await expect(prisma.$executeRawUnsafe('TRUNCATE matrix_revision_artifacts')).rejects.toThrow(
      /immutable MatrixRevision artifacts and cannot be truncated/i,
    );

    const artifactlessRevisionId = uuidv7();
    const baseline = await materialize();
    await expect(
      prisma.$transaction(async (transaction) => {
        await insertDirectRevision(transaction, artifactlessRevisionId, baseline, {
          includeArtifacts: false,
        });
        await recordFreezeAudit(transaction, artifactlessRevisionId);
      }),
    ).rejects.toThrow(/requires exactly one CSV, one XLSX, and one DOCX artifact/i);
  });

  it('stores the renderer’s exact frozen CSV, XLSX, and DOCX bytes rather than rebuilding live state on download', async () => {
    const store = new PrismaTailoringStore(
      prisma,
      new AuditService(() => new Date('2026-08-04T12:00:00.000Z'), uuidv7),
    );
    const result = await store.freezeMatrixRevision({
      organizationId,
      actorPersonId,
      actorSessionId: null,
      request: { projectId, requirementSetId },
    });

    if (result.kind !== 'FROZEN') {
      throw new Error('Expected the valid T4 fixture matrix to freeze.');
    }
    persistedMatrixRevisionIds.push(result.revision.id);
    persistedAuditObjectIds.push(result.revision.id);

    const [csv, xlsx, docx] = await Promise.all([
      store.findMatrixRevisionArtifact(organizationId, result.revision.id, 'CSV'),
      store.findMatrixRevisionArtifact(organizationId, result.revision.id, 'XLSX'),
      store.findMatrixRevisionArtifact(organizationId, result.revision.id, 'DOCX'),
    ]);

    expect(csv?.content).toEqual(renderMatrixRevisionCsv(result.revision));
    expect(xlsx?.content).toEqual(renderMatrixRevisionXlsx(result.revision));
    expect(docx?.content).toEqual(renderClosureReportDocx(result.revision));
    expect(csv?.artifact.contentSha256).toBe(sha256Hex(csv?.content ?? new Uint8Array()));
    expect(xlsx?.artifact.contentSha256).toBe(sha256Hex(xlsx?.content ?? new Uint8Array()));
    expect(docx?.artifact.contentSha256).toBe(sha256Hex(docx?.content ?? new Uint8Array()));

    await prisma.project.update({
      where: { id: projectId },
      data: { name: `T4 matrix changed after frozen bytes ${randomUUID().slice(0, 8)}` },
    });

    // Re-read after a live mutation. Holding only the earlier buffer would not
    // prove that the download path avoids a live re-render.
    const [downloadedCsv, downloadedXlsx, downloadedDocx] = await Promise.all([
      store.findMatrixRevisionArtifact(organizationId, result.revision.id, 'CSV'),
      store.findMatrixRevisionArtifact(organizationId, result.revision.id, 'XLSX'),
      store.findMatrixRevisionArtifact(organizationId, result.revision.id, 'DOCX'),
    ]);
    expect(downloadedCsv?.content).toEqual(csv?.content);
    expect(downloadedXlsx?.content).toEqual(xlsx?.content);
    expect(downloadedDocx?.content).toEqual(docx?.content);
    expect(downloadedCsv?.content).toEqual(renderMatrixRevisionCsv(result.revision));
    expect(downloadedXlsx?.content).toEqual(renderMatrixRevisionXlsx(result.revision));
    expect(downloadedDocx?.content).toEqual(renderClosureReportDocx(result.revision));
  });
});
