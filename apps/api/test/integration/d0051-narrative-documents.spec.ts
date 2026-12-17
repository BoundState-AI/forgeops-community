// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import {
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_ROLE_PEOPLE,
  type ClosureRoadmapContent,
  type ImplementationGuideContent,
  type MatrixRevision,
  type NarrativeDocumentDraft,
} from '@forgeops/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { v7 as uuidv7 } from 'uuid';

import { type Prisma, PrismaService } from '../../src/infrastructure/database/prisma.service';
import { AuditService } from '../../src/audit/audit.service';
import { PrismaTailoringStore } from '../../src/tailoring/prisma-tailoring.store';
import {
  NARRATIVE_DOCUMENT_ARTIFACT_RENDERER_VERSION,
  renderClosureRoadmapDocx,
  renderImplementationGuideDocx,
  sha256Hex,
} from '../../src/tailoring/matrix-revision-artifacts';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const organizationId = SYNTHETIC_ORGANIZATION_ID;
const actorPersonId = SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId;
const narrativeCreatedAuditAction = 'tailoring.narrative_documents.created';

const projectId = uuidv7();
const sourceDocumentId = uuidv7();
const sourceDocumentRevisionId = uuidv7();
const evidenceDocumentId = uuidv7();
const evidenceDocumentRevisionId = uuidv7();
const requirementSetId = uuidv7();
const tailoringSchemeId = uuidv7();
const tailoringCodeId = 'D0051-OPEN-GAP';

const requirements = {
  openGap: uuidv7(),
  undecided: uuidv7(),
} as const;

const openGapAssessmentId = uuidv7();
const evidenceLinkId = uuidv7();
const gapId = uuidv7();

/**
 * The direct-write content deliberately authors nothing about specific
 * requirements or gaps, so the same fixture is valid over any revision of
 * this matrix.
 */
const directGuideContent: ImplementationGuideContent = {
  kind: 'IMPLEMENTATION_GUIDE',
  title: 'Direct-write synthetic implementation guide',
  purpose: 'Prove the database-side narrative-document invariants.',
  translationRules: null,
  requirementNarratives: [],
};

let prisma: PrismaService;
let store: PrismaTailoringStore;
let initialized = false;

const persistedMatrixRevisionIds: string[] = [];
const persistedNarrativeDraftIds: string[] = [];
const persistedAuditObjectIds: string[] = [];
let freezeOrdinal = 0;

async function recordNarrativeAudit(
  transaction: Prisma.TransactionClient,
  narrativeDocumentDraftId: string,
  action = narrativeCreatedAuditAction,
) {
  await transaction.activityEvent.create({
    data: {
      id: uuidv7(),
      organizationId,
      actorPersonId,
      actorSessionId: null,
      action,
      objectType: 'NarrativeDocumentDraft',
      objectId: narrativeDocumentDraftId,
      correlationId: `d0051-narrative-${randomUUID().slice(0, 8)}`,
      summary: 'Synthetic audit record for direct narrative-document invariant coverage.',
      details: { fixture: 'd0051-narrative-documents' },
    },
  });
}

interface DirectNarrativeOverrides {
  includeArtifact?: boolean;
  includeAudit?: boolean;
  contentSha256?: string;
}

async function insertDirectNarrativeDraft(
  transaction: Prisma.TransactionClient,
  matrixRevision: MatrixRevision,
  narrativeDocumentDraftId: string,
  overrides: DirectNarrativeOverrides = {},
) {
  await transaction.$executeRaw`
    INSERT INTO narrative_document_drafts (
      narrative_document_draft_id, organization_id, matrix_revision_id, kind, version,
      content, created_by_person_id, created_session_id, updated_by_person_id, updated_session_id
    ) VALUES (
      ${narrativeDocumentDraftId}::uuid, ${organizationId}::uuid, ${matrixRevision.id}::uuid,
      ${'IMPLEMENTATION_GUIDE'}::"NarrativeDocumentKind", 1,
      ${JSON.stringify(directGuideContent)}::jsonb,
      ${actorPersonId}::uuid, NULL, ${actorPersonId}::uuid, NULL
    )
  `;

  if (overrides.includeArtifact !== false) {
    const docx = renderImplementationGuideDocx(matrixRevision, directGuideContent);
    await transaction.$executeRaw`
      INSERT INTO narrative_document_artifacts (
        narrative_document_artifact_id, organization_id, narrative_document_draft_id,
        version, format, content, content_sha256, renderer_version
      ) VALUES (
        ${uuidv7()}::uuid, ${organizationId}::uuid, ${narrativeDocumentDraftId}::uuid,
        1, ${'DOCX'}::"NarrativeDocumentArtifactFormat", ${Buffer.from(docx)},
        ${overrides.contentSha256 ?? sha256Hex(docx)}::char(64),
        ${NARRATIVE_DOCUMENT_ARTIFACT_RENDERER_VERSION}
      )
    `;
  }

  if (overrides.includeAudit !== false) {
    await recordNarrativeAudit(transaction, narrativeDocumentDraftId);
  }
}

/** Narrow a draft's discriminated content to the guide deliverable it must be. */
function guideContent(draft: NarrativeDocumentDraft): ImplementationGuideContent {
  if (draft.content.kind !== 'IMPLEMENTATION_GUIDE') {
    throw new Error('Expected implementation-guide content on the draft.');
  }
  return draft.content;
}

function roadmapContent(draft: NarrativeDocumentDraft): ClosureRoadmapContent {
  if (draft.content.kind !== 'CLOSURE_ROADMAP') {
    throw new Error('Expected closure-roadmap content on the draft.');
  }
  return draft.content;
}

/** One store-frozen revision per caller; the freeze audit rides in its transaction. */
async function freezeRevision(): Promise<MatrixRevision> {
  freezeOrdinal += 1;
  // Matrix freezes coalesce identical snapshots by design. Each invariant
  // below needs an independent frozen parent, so deliberately change a field
  // that the materializer captures instead of assuming a retry mints a row.
  await prisma.project.update({
    where: { id: projectId },
    data: { name: `D-0051 Narrative Documents snapshot ${freezeOrdinal}` },
  });
  const frozen = await store.freezeMatrixRevision({
    organizationId,
    actorPersonId,
    actorSessionId: null,
    request: { projectId, requirementSetId },
  });
  if (frozen.kind !== 'FROZEN') {
    throw new Error('Expected the D-0051 fixture to freeze its matrix revision.');
  }

  persistedMatrixRevisionIds.push(frozen.revision.id);
  persistedAuditObjectIds.push(frozen.revision.id);
  return frozen.revision;
}

beforeAll(async () => {
  prisma = new PrismaService();
  store = new PrismaTailoringStore(
    prisma,
    new AuditService(() => new Date('2026-08-07T12:00:00.000Z'), uuidv7),
  );
  const existingProgram = await prisma.program.findFirstOrThrow({ where: { organizationId } });

  await prisma.project.create({
    data: {
      id: projectId,
      organizationId,
      programId: existingProgram.id,
      name: `D-0051 Narrative Documents ${randomUUID().slice(0, 8)}`,
      description: 'Isolated fixture for human-authored Word deliverables over frozen revisions.',
    },
  });

  await prisma.document.create({
    data: {
      id: sourceDocumentId,
      organizationId,
      documentNumber: `D0051-NARRATIVE-SOURCE-${randomUUID().slice(0, 8)}`,
      title: 'Synthetic narrative-document source',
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
      documentNumber: `D0051-NARRATIVE-EVIDENCE-${randomUUID().slice(0, 8)}`,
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
      sourceFileName: 'd0051-narrative-documents.csv',
      importedByPersonId: actorPersonId,
      requirementCount: Object.keys(requirements).length,
    },
  });
  await prisma.sourceRequirement.createMany({
    data: [
      {
        id: requirements.openGap,
        organizationId,
        requirementSetId,
        documentRevisionId: sourceDocumentRevisionId,
        sourceTag: 'D0051-OPEN-GAP',
        verbatimText: 'A governed open gap gives the closure roadmap something frozen to claim.',
        sourceModality: 'shall',
        locatorPage: 1,
        locatorSection: 'D0051.1',
        locatorAdditional: {},
        parentId: null,
        ordinal: 0,
        provenance: 'STRUCTURED_IMPORT',
      },
      {
        id: requirements.undecided,
        organizationId,
        requirementSetId,
        documentRevisionId: sourceDocumentRevisionId,
        sourceTag: 'D0051-UNDECIDED',
        verbatimText: 'An undecided requirement still appears in the implementation guide.',
        sourceModality: 'shall',
        locatorPage: 2,
        locatorSection: 'D0051.2',
        locatorAdditional: {},
        parentId: null,
        ordinal: 1,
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
        name: 'D-0051 direct-write vocabulary',
        description: 'A governed code set for frozen narrative-document sources.',
        isActive: true,
      },
    });
    await transaction.tailoringCode.create({
      data: {
        id: uuidv7(),
        organizationId,
        tailoringSchemeId,
        codeId: tailoringCodeId,
        label: 'Open gap requiring closure',
        definition: 'Requires anchored evidence and a gap before closure.',
        requiresRationale: true,
        requiresEvidence: true,
        countsAsGap: true,
        requiresExternalAcceptance: false,
        isTerminal: false,
      },
    });
  });

  const gapRationale = 'A human-authoritative condition remains open in this synthetic project.';
  await prisma.$transaction(async (transaction) => {
    await transaction.tailoringAssessment.create({
      data: {
        id: openGapAssessmentId,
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
        tailoringAssessmentId: openGapAssessmentId,
        artifactDocumentRevisionId: evidenceDocumentRevisionId,
        summary: 'Released synthetic artifact anchors this open-gap assessment.',
        sourceLabel: 'Synthetic D-0051 evidence artifact A',
      },
    });
    await transaction.gap.create({
      data: {
        id: gapId,
        organizationId,
        projectId,
        sourceRequirementId: requirements.openGap,
        tailoringAssessmentId: openGapAssessmentId,
        condition: gapRationale,
        requiresExternalAcceptance: false,
      },
    });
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
        ['narrative_document_artifacts', 'narrative_document_artifacts_immutable'],
        ['narrative_document_drafts', 'narrative_document_drafts_capture_and_validate'],
        ['matrix_revisions', 'matrix_revisions_immutable'],
        ['matrix_revision_artifacts', 'matrix_revision_artifacts_immutable'],
        ['activity_events', 'activity_events_no_update_delete'],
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
        DELETE FROM narrative_document_artifacts
        WHERE organization_id = ${organizationId}::uuid
          AND narrative_document_draft_id = ANY(${persistedNarrativeDraftIds}::uuid[])
      `;
      await transaction.$executeRaw`
        DELETE FROM narrative_document_drafts
        WHERE organization_id = ${organizationId}::uuid
          AND narrative_document_draft_id = ANY(${persistedNarrativeDraftIds}::uuid[])
      `;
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
        where: { organizationId, objectId: { in: persistedAuditObjectIds } },
      });
      await transaction.gap.deleteMany({ where: { organizationId, projectId, id: gapId } });
      await transaction.tailoringEvidenceLink.deleteMany({
        where: { organizationId, projectId, id: evidenceLinkId },
      });
      await transaction.tailoringAssessment.deleteMany({
        where: { organizationId, projectId, id: openGapAssessmentId },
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

describe('D-0051: narrative documents are audited, versioned, immutable DOCX history', () => {
  it('enforces audited, versioned, immutable DOCX narrative history through direct database writes', async () => {
    const frozenRevision = await freezeRevision();
    const narrativeDocumentDraftId = uuidv7();

    await prisma.$transaction(async (transaction) => {
      await insertDirectNarrativeDraft(transaction, frozenRevision, narrativeDocumentDraftId);
    });
    persistedNarrativeDraftIds.push(narrativeDocumentDraftId);
    persistedAuditObjectIds.push(narrativeDocumentDraftId);

    const draft = await prisma.narrativeDocumentDraft.findUniqueOrThrow({
      where: { id: narrativeDocumentDraftId },
    });
    const artifacts = await prisma.narrativeDocumentArtifact.findMany({
      where: { organizationId, narrativeDocumentDraftId },
    });
    expect(draft).toMatchObject({
      matrixRevisionId: frozenRevision.id,
      kind: 'IMPLEMENTATION_GUIDE',
      version: 1,
      createdByPersonId: actorPersonId,
      updatedByPersonId: actorPersonId,
    });
    expect(artifacts).toHaveLength(1);
    expect(artifacts[0]).toMatchObject({
      version: 1,
      format: 'DOCX',
      rendererVersion: NARRATIVE_DOCUMENT_ARTIFACT_RENDERER_VERSION,
    });
    expect(sha256Hex(artifacts[0]!.content)).toBe(artifacts[0]!.contentSha256);

    // A valid hash alone is not enough: an artifact for another version must
    // be captured with that version's draft update, not appended later by a
    // direct writer after this v1 deliverable was already committed.
    const lateDocx = renderImplementationGuideDocx(frozenRevision, directGuideContent);
    await expect(
      prisma.$executeRaw`
        INSERT INTO narrative_document_artifacts (
          narrative_document_artifact_id, organization_id, narrative_document_draft_id,
          version, format, content, content_sha256, renderer_version
        ) VALUES (
          ${uuidv7()}::uuid, ${organizationId}::uuid, ${narrativeDocumentDraftId}::uuid,
          2, ${'DOCX'}::"NarrativeDocumentArtifactFormat", ${Buffer.from(lateDocx)},
          ${sha256Hex(lateDocx)}::char(64), ${NARRATIVE_DOCUMENT_ARTIFACT_RENDERER_VERSION}
        )
      `,
    ).rejects.toThrow(/matching NarrativeDocumentDraft version capture transaction/i);

    await expect(
      prisma.$executeRaw`
        UPDATE narrative_document_drafts
        SET version = 3
        WHERE narrative_document_draft_id = ${narrativeDocumentDraftId}::uuid
      `,
    ).rejects.toThrow(/version must increase by exactly one/i);
    await expect(
      prisma.$executeRaw`
        UPDATE narrative_document_drafts
        SET kind = ${'CLOSURE_ROADMAP'}::"NarrativeDocumentKind"
        WHERE narrative_document_draft_id = ${narrativeDocumentDraftId}::uuid
      `,
    ).rejects.toThrow(/identity, frozen revision, kind, and creation provenance are immutable/i);
    await expect(
      prisma.$executeRaw`
        UPDATE narrative_document_drafts
        SET matrix_revision_id = ${uuidv7()}::uuid
        WHERE narrative_document_draft_id = ${narrativeDocumentDraftId}::uuid
      `,
    ).rejects.toThrow(/identity, frozen revision, kind, and creation provenance are immutable/i);
    await expect(
      prisma.narrativeDocumentArtifact.update({
        where: { id: artifacts[0]!.id },
        data: { rendererVersion: 'different-narrative-layout/v2' },
      }),
    ).rejects.toThrow(/NarrativeDocumentArtifact .* is immutable/i);
    await expect(
      prisma.narrativeDocumentArtifact.delete({ where: { id: artifacts[0]!.id } }),
    ).rejects.toThrow(/NarrativeDocumentArtifact .* is immutable/i);
    await expect(prisma.$executeRawUnsafe('TRUNCATE narrative_document_artifacts')).rejects.toThrow(
      /narrative-document history and cannot be truncated/i,
    );

    const auditlessRevision = await freezeRevision();
    await expect(
      prisma.$transaction(async (transaction) => {
        await insertDirectNarrativeDraft(transaction, auditlessRevision, uuidv7(), {
          includeAudit: false,
        });
      }),
    ).rejects.toThrow(/requires ActivityEvent tailoring\.narrative_documents\.created/i);
    const artifactlessRevision = await freezeRevision();
    await expect(
      prisma.$transaction(async (transaction) => {
        await insertDirectNarrativeDraft(transaction, artifactlessRevision, uuidv7(), {
          includeArtifact: false,
        });
      }),
    ).rejects.toThrow(/requires exactly one DOCX artifact/i);
    const badHashRevision = await freezeRevision();
    await expect(
      prisma.$transaction(async (transaction) => {
        await insertDirectNarrativeDraft(transaction, badHashRevision, uuidv7(), {
          contentSha256: '0'.repeat(64),
        });
      }),
    ).rejects.toThrow(/content SHA-256 must exactly match the stored bytes/i);
  });

  it('stores deterministic DOCX bytes for each human draft version over the frozen revision', async () => {
    const frozenRevision = await freezeRevision();

    const created = await store.createNarrativeDocumentDraft({
      organizationId,
      actorPersonId,
      actorSessionId: null,
      matrixRevisionId: frozenRevision.id,
      kind: 'IMPLEMENTATION_GUIDE',
    });
    if (created.kind !== 'CREATED') {
      throw new Error('Expected the first narrative document request to create a draft.');
    }
    persistedNarrativeDraftIds.push(created.draft.id);
    persistedAuditObjectIds.push(created.draft.id);
    const firstArtifact = await store.findNarrativeDocumentArtifact(
      organizationId,
      created.draft.id,
      1,
    );
    expect(firstArtifact?.kind).toBe('IMPLEMENTATION_GUIDE');
    expect(firstArtifact?.content).toEqual(
      renderImplementationGuideDocx(frozenRevision, guideContent(created.draft)),
    );
    expect(firstArtifact?.artifact.contentSha256).toBe(
      sha256Hex(firstArtifact?.content ?? new Uint8Array()),
    );

    // A repeat create answers with the one existing draft, and the roadmap is
    // an independent deliverable that coexists over the same frozen revision.
    const repeated = await store.createNarrativeDocumentDraft({
      organizationId,
      actorPersonId,
      actorSessionId: null,
      matrixRevisionId: frozenRevision.id,
      kind: 'IMPLEMENTATION_GUIDE',
    });
    expect(repeated).toMatchObject({ kind: 'EXISTING', draft: { id: created.draft.id } });
    const roadmap = await store.createNarrativeDocumentDraft({
      organizationId,
      actorPersonId,
      actorSessionId: null,
      matrixRevisionId: frozenRevision.id,
      kind: 'CLOSURE_ROADMAP',
    });
    if (roadmap.kind !== 'CREATED') {
      throw new Error('Expected the closure roadmap request to create its own draft.');
    }
    persistedNarrativeDraftIds.push(roadmap.draft.id);
    persistedAuditObjectIds.push(roadmap.draft.id);

    // Mutating live project data after the report froze cannot change either
    // an existing narrative artifact or the next draft version's frozen source.
    await prisma.project.update({
      where: { id: projectId },
      data: { name: `D-0051 project changed after freeze ${randomUUID().slice(0, 8)}` },
    });
    const updated = await store.updateNarrativeDocumentDraft({
      organizationId,
      actorPersonId,
      actorSessionId: null,
      narrativeDocumentDraftId: created.draft.id,
      request: {
        expectedVersion: created.draft.version,
        content: {
          kind: 'IMPLEMENTATION_GUIDE',
          title: 'Requirement implementation guide',
          purpose: 'A human-authored update that does not adjudicate the matrix.',
          translationRules: null,
          requirementNarratives: [
            {
              sourceRequirementId: requirements.openGap,
              whyItExists: 'The frozen open gap is the roadmap driver.',
              currentPosition: 'The gap remains open at capture time.',
              requiredAction: 'Close the gap through its governed closure actions.',
              closureTest: 'The frozen record shows the gap closed in a later revision.',
            },
          ],
        },
      },
    });
    if (updated.kind !== 'UPDATED') {
      throw new Error('Expected the narrative document update to advance the draft version.');
    }
    const [storedFirst, storedSecond] = await Promise.all([
      store.findNarrativeDocumentArtifact(organizationId, updated.draft.id, 1),
      store.findNarrativeDocumentArtifact(organizationId, updated.draft.id, 2),
    ]);
    expect(updated.draft.version).toBe(2);
    expect(updated.draft.artifacts.map((artifact) => artifact.version)).toEqual([1, 2]);
    expect(storedFirst?.content).toEqual(firstArtifact?.content);
    expect(storedSecond?.content).toEqual(
      renderImplementationGuideDocx(frozenRevision, guideContent(updated.draft)),
    );
    expect(storedSecond?.artifact.contentSha256).toBe(
      sha256Hex(storedSecond?.content ?? new Uint8Array()),
    );

    // The roadmap may claim only gaps the frozen revision contains.
    const roadmapUpdated = await store.updateNarrativeDocumentDraft({
      organizationId,
      actorPersonId,
      actorSessionId: null,
      narrativeDocumentDraftId: roadmap.draft.id,
      request: {
        expectedVersion: roadmap.draft.version,
        content: {
          kind: 'CLOSURE_ROADMAP',
          title: 'Gap closure roadmap',
          managementObjective: 'Close the one frozen open gap.',
          releaseGates: null,
          criticalPath: null,
          firstTenDays: null,
          programControls: null,
          gates: [
            {
              name: 'Gate 0 - Records',
              workPackages: [
                {
                  code: 'WP-01',
                  title: 'Close the frozen gap',
                  narrative: 'Deliver the governed closure evidence.',
                  gapIds: [gapId],
                },
              ],
            },
          ],
        },
      },
    });
    if (roadmapUpdated.kind !== 'UPDATED') {
      throw new Error('Expected the closure roadmap update to advance the draft version.');
    }
    const roadmapArtifact = await store.findNarrativeDocumentArtifact(
      organizationId,
      roadmapUpdated.draft.id,
      2,
    );
    expect(roadmapArtifact?.kind).toBe('CLOSURE_ROADMAP');
    expect(roadmapArtifact?.content).toEqual(
      renderClosureRoadmapDocx(frozenRevision, roadmapContent(roadmapUpdated.draft)),
    );

    // A foreign gap id, a stale version, and cross-kind content are typed
    // refusals that leave the draft and its artifact history untouched.
    const foreignGapId = uuidv7();
    await expect(
      store.updateNarrativeDocumentDraft({
        organizationId,
        actorPersonId,
        actorSessionId: null,
        narrativeDocumentDraftId: roadmapUpdated.draft.id,
        request: {
          expectedVersion: roadmapUpdated.draft.version,
          content: {
            kind: 'CLOSURE_ROADMAP',
            title: 'Gap closure roadmap',
            managementObjective: null,
            releaseGates: null,
            criticalPath: null,
            firstTenDays: null,
            programControls: null,
            gates: [
              {
                name: 'Gate 0 - Records',
                workPackages: [
                  {
                    code: 'WP-01',
                    title: 'Claim a gap the revision does not contain',
                    narrative: null,
                    gapIds: [foreignGapId],
                  },
                ],
              },
            ],
          },
        },
      }),
    ).resolves.toEqual({
      kind: 'INVALID_REFERENCE',
      message: `Gap ${foreignGapId} is not part of the frozen matrix revision.`,
    });
    await expect(
      store.updateNarrativeDocumentDraft({
        organizationId,
        actorPersonId,
        actorSessionId: null,
        narrativeDocumentDraftId: updated.draft.id,
        request: { expectedVersion: 1, content: updated.draft.content },
      }),
    ).resolves.toEqual({ kind: 'VERSION_CONFLICT', currentVersion: 2 });
    await expect(
      store.updateNarrativeDocumentDraft({
        organizationId,
        actorPersonId,
        actorSessionId: null,
        narrativeDocumentDraftId: updated.draft.id,
        request: { expectedVersion: 2, content: roadmapUpdated.draft.content },
      }),
    ).resolves.toEqual({ kind: 'KIND_MISMATCH' });

    const unchanged = await store.findNarrativeDocumentDraft(
      organizationId,
      frozenRevision.id,
      'IMPLEMENTATION_GUIDE',
    );
    expect(unchanged?.version).toBe(2);
    expect(unchanged?.artifacts.map((artifact) => artifact.version)).toEqual([1, 2]);
  });
});
