// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import { SYNTHETIC_ORGANIZATION_ID, SYNTHETIC_ROLE_PEOPLE } from '@forgeops/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { v7 as uuidv7 } from 'uuid';

import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { deleteWorkItemsForTest } from './work-item-test-cleanup';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const organizationId = SYNTHETIC_ORGANIZATION_ID;
const actorPersonId = SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId;

const projectId = uuidv7();
const otherProjectId = uuidv7();
const sourceDocumentId = uuidv7();
const sourceDocumentRevisionId = uuidv7();
const draftArtifactDocumentId = uuidv7();
const draftArtifactDocumentRevisionId = uuidv7();
const requirementSetId = uuidv7();
const tailoringSchemeId = uuidv7();
const historicalTailoringSchemeId = uuidv7();
const otherTailoringSchemeId = uuidv7();
const sealedSchemeId = uuidv7();

const requirements = {
  requiresRationale: uuidv7(),
  permitsNoRationale: uuidv7(),
  inactiveScheme: uuidv7(),
  inactiveSchemeCodeFreeHistory: uuidv7(),
  initiallySuperseded: uuidv7(),
  selfReference: uuidv7(),
  orphanedSuccessor: uuidv7(),
  evidenceMissing: uuidv7(),
  evidenceBound: uuidv7(),
  evidenceAnchor: uuidv7(),
  gapMissing: uuidv7(),
  notAGap: uuidv7(),
  gapClosure: uuidv7(),
  gapInitialState: uuidv7(),
  gapSupersede: uuidv7(),
  gapLineage: uuidv7(),
  gapCrossCellParent: uuidv7(),
  gapCrossCellChild: uuidv7(),
  gapCrossProjectParent: uuidv7(),
  gapCrossProjectChild: uuidv7(),
  gapCloseLinkRace: uuidv7(),
  gapCancellationGuard: uuidv7(),
} as const;

const codes = {
  requiresRationale: 'T3-REASON-REQUIRED',
  permitsNoRationale: 'T3-REASON-OPTIONAL',
  historical: 'T3-HISTORICAL',
  requiresEvidence: 'T3-EVIDENCE-REQUIRED',
  countsAsGap: 'T3-GAP-EXTERNAL',
} as const;

let prisma: PrismaService;
let programId: string;
let initialized = false;
let nextWorkItemSequence = 1_700_000_000 + Math.floor(Math.random() * 100_000_000);

function assessmentData(
  sourceRequirementId: string,
  code: string,
  rationale: string | null,
  id = uuidv7(),
  targetProjectId = projectId,
  targetTailoringSchemeId = tailoringSchemeId,
) {
  return {
    id,
    organizationId,
    projectId: targetProjectId,
    sourceRequirementId,
    applicability: 'APPLICABLE' as const,
    tailoringSchemeId: targetTailoringSchemeId,
    code,
    rationale,
    adjudicatedByPersonId: actorPersonId,
  };
}

async function createWorkItem(targetProjectId: string, state: 'DRAFT' | 'CLOSED' | 'CANCELLED') {
  const id = uuidv7();
  const title = `T3 closure action ${randomUUID().slice(0, 8)}`;

  return prisma.workItem.create({
    data: {
      id,
      organizationId,
      displayId: `T3-${randomUUID().slice(0, 8)}`,
      sequenceNumber: nextWorkItemSequence++,
      title,
      normalizedTitle: title.toLowerCase(),
      description: 'Synthetic closure action used to exercise T3 database invariants.',
      type: 'ACTION',
      state,
      projectId: targetProjectId,
      requesterPersonId: actorPersonId,
      requestedDate: new Date(),
    },
  });
}

interface ExternalGapFixtureOptions {
  projectId?: string;
  tailoringSchemeId?: string;
}

async function createExternalGap(
  sourceRequirementId: string,
  options: ExternalGapFixtureOptions = {},
): Promise<{
  assessmentId: string;
  gapId: string;
}> {
  const targetProjectId = options.projectId ?? projectId;
  const targetTailoringSchemeId = options.tailoringSchemeId ?? tailoringSchemeId;
  const assessmentId = uuidv7();
  const gapId = uuidv7();
  const rationale = 'A human-authoritative condition needs an external acceptance decision.';

  await prisma.$transaction(async (transaction) => {
    await transaction.tailoringAssessment.create({
      data: assessmentData(
        sourceRequirementId,
        codes.countsAsGap,
        rationale,
        assessmentId,
        targetProjectId,
        targetTailoringSchemeId,
      ),
    });
    await transaction.gap.create({
      data: {
        id: gapId,
        organizationId,
        projectId: targetProjectId,
        sourceRequirementId,
        tailoringAssessmentId: assessmentId,
        condition: rationale,
        requiresExternalAcceptance: true,
      },
    });
  });

  return { assessmentId, gapId };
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
      name: `T3 Gap Invariants ${randomUUID().slice(0, 8)}`,
      description: 'Isolated direct-write fixture for T3 semantic invariants.',
    },
  });
  await prisma.project.create({
    data: {
      id: otherProjectId,
      organizationId,
      programId,
      name: `T3 Gap Foreign Work ${randomUUID().slice(0, 8)}`,
      description: 'Supplies a same-tenant, wrong-project closure action.',
    },
  });

  await prisma.document.create({
    data: {
      id: sourceDocumentId,
      organizationId,
      documentNumber: `T3-GAP-SOURCE-${randomUUID().slice(0, 8)}`,
      title: 'Synthetic T3 gap-invariant source',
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
      id: draftArtifactDocumentId,
      organizationId,
      documentNumber: `T3-GAP-DRAFT-${randomUUID().slice(0, 8)}`,
      title: 'Synthetic T3 unfrozen evidence artifact',
    },
  });
  await prisma.documentRevision.create({
    data: {
      id: draftArtifactDocumentRevisionId,
      organizationId,
      documentId: draftArtifactDocumentId,
      revisionLabel: 'A',
      contentHashAlgorithm: 'SHA-256',
      contentHashDigest: 'b'.repeat(64),
      authoredByPersonId: actorPersonId,
    },
  });

  await prisma.requirementSet.create({
    data: {
      id: requirementSetId,
      organizationId,
      documentRevisionId: sourceDocumentRevisionId,
      sourceFileSha256: randomUUID().replaceAll('-', '').padEnd(64, '0').slice(0, 64),
      sourceFileName: 't3-gap-invariants.csv',
      importedByPersonId: actorPersonId,
      requirementCount: Object.keys(requirements).length,
    },
  });
  await prisma.sourceRequirement.createMany({
    data: Object.entries(requirements).map(([name, id], ordinal) => ({
      id,
      organizationId,
      requirementSetId,
      documentRevisionId: sourceDocumentRevisionId,
      sourceTag: `T3-${name.toUpperCase()}`,
      verbatimText: `Synthetic T3 invariant requirement for ${name}.`,
      sourceModality: 'shall',
      locatorPage: ordinal + 1,
      locatorSection: `T3.${String(ordinal + 1)}`,
      locatorAdditional: {},
      parentId: null,
      ordinal,
      provenance: 'STRUCTURED_IMPORT',
    })),
  });

  await prisma.$transaction(async (transaction) => {
    await transaction.tailoringScheme.create({
      data: {
        id: tailoringSchemeId,
        organizationId,
        projectId,
        name: 'T3 direct-invariant scheme',
        description: 'Exposes each T3 semantic flag to direct database writes.',
        isActive: true,
      },
    });
    await transaction.tailoringCode.createMany({
      data: [
        {
          id: uuidv7(),
          organizationId,
          tailoringSchemeId,
          codeId: codes.requiresRationale,
          label: 'Rationale required',
          definition: 'A selected code that requires a human reason.',
          requiresRationale: true,
          requiresEvidence: false,
          countsAsGap: false,
          requiresExternalAcceptance: false,
          isTerminal: false,
        },
        {
          id: uuidv7(),
          organizationId,
          tailoringSchemeId,
          codeId: codes.permitsNoRationale,
          label: 'Rationale optional',
          definition: 'A selected code that intentionally permits no rationale.',
          requiresRationale: false,
          requiresEvidence: false,
          countsAsGap: false,
          requiresExternalAcceptance: false,
          isTerminal: true,
        },
        {
          id: uuidv7(),
          organizationId,
          tailoringSchemeId,
          codeId: codes.requiresEvidence,
          label: 'Evidence required',
          definition: 'A selected code that must be supported by a frozen artifact.',
          requiresRationale: true,
          requiresEvidence: true,
          countsAsGap: false,
          requiresExternalAcceptance: false,
          isTerminal: false,
        },
        {
          id: uuidv7(),
          organizationId,
          tailoringSchemeId,
          codeId: codes.countsAsGap,
          label: 'Gap with external acceptance',
          definition: 'A human assessment that creates a gap and needs external acceptance.',
          requiresRationale: true,
          requiresEvidence: false,
          countsAsGap: true,
          requiresExternalAcceptance: true,
          isTerminal: false,
        },
      ],
    });
    await transaction.tailoringScheme.create({
      data: {
        id: historicalTailoringSchemeId,
        organizationId,
        projectId,
        name: 'T3 retired vocabulary',
        description: 'Proves an arbitrary inactive scheme cannot govern a new assessment.',
        isActive: false,
      },
    });
    await transaction.tailoringCode.create({
      data: {
        id: uuidv7(),
        organizationId,
        tailoringSchemeId: historicalTailoringSchemeId,
        codeId: codes.historical,
        label: 'Historical only',
        definition: 'A retired code used only to prove selection governance.',
        requiresRationale: false,
        requiresEvidence: false,
        countsAsGap: false,
        requiresExternalAcceptance: false,
        isTerminal: true,
      },
    });
    await transaction.tailoringScheme.create({
      data: {
        id: otherTailoringSchemeId,
        organizationId,
        projectId: otherProjectId,
        name: 'T3 cross-project invariant scheme',
        description: 'Lets the direct-write fixture prove gap predecessors cannot cross projects.',
        isActive: true,
      },
    });
    await transaction.tailoringCode.create({
      data: {
        id: uuidv7(),
        organizationId,
        tailoringSchemeId: otherTailoringSchemeId,
        codeId: codes.countsAsGap,
        label: 'Gap with external acceptance',
        definition: 'A cross-project fixture code with the same governed semantics.',
        requiresRationale: true,
        requiresEvidence: false,
        countsAsGap: true,
        requiresExternalAcceptance: true,
        isTerminal: false,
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

    // The governed rows intentionally reject generic deletion. Keep trigger
    // suppression and cleanup in one transaction so a failed cleanup cannot
    // accidentally leave an immutability guard disabled for another suite.
    await prisma.$transaction(async (transaction) => {
      const immutableTriggers = [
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

      await transaction.gapWorkItem.deleteMany({
        where: { organizationId, projectId: { in: [projectId, otherProjectId] } },
      });
      await transaction.gap.deleteMany({
        where: { organizationId, projectId: { in: [projectId, otherProjectId] } },
      });
      await transaction.tailoringEvidenceLink.deleteMany({
        where: { organizationId, projectId: { in: [projectId, otherProjectId] } },
      });
      await transaction.tailoringAssessment.deleteMany({
        where: { organizationId, projectId: { in: [projectId, otherProjectId] } },
      });
      await transaction.tailoringCode.deleteMany({
        where: {
          organizationId,
          tailoringSchemeId: {
            in: [
              tailoringSchemeId,
              historicalTailoringSchemeId,
              otherTailoringSchemeId,
              sealedSchemeId,
            ],
          },
        },
      });
      await transaction.tailoringScheme.deleteMany({
        where: {
          id: {
            in: [
              tailoringSchemeId,
              historicalTailoringSchemeId,
              otherTailoringSchemeId,
              sealedSchemeId,
            ],
          },
        },
      });
      await transaction.sourceRequirement.deleteMany({
        where: { organizationId, requirementSetId },
      });

      for (const [table, trigger] of [...immutableTriggers].reverse()) {
        await transaction.$executeRawUnsafe(`ALTER TABLE ${table} ENABLE TRIGGER ${trigger}`);
      }
    });

    await deleteWorkItemsForTest(prisma, {
      organizationId,
      projectId: { in: [projectId, otherProjectId] },
    });
    await prisma.requirementSet.delete({ where: { id: requirementSetId } });
    await prisma.$transaction(async (transaction) => {
      await transaction.$executeRawUnsafe(
        'ALTER TABLE document_revisions DISABLE TRIGGER document_revisions_no_released_delete',
      );
      await transaction.documentRevision.deleteMany({
        where: { id: { in: [sourceDocumentRevisionId, draftArtifactDocumentRevisionId] } },
      });
      await transaction.$executeRawUnsafe(
        'ALTER TABLE document_revisions ENABLE TRIGGER document_revisions_no_released_delete',
      );
    });
    await prisma.document.deleteMany({
      where: { id: { in: [sourceDocumentId, draftArtifactDocumentId] } },
    });
    await prisma.project.deleteMany({ where: { id: { in: [projectId, otherProjectId] } } });
  } finally {
    // A missing DATABASE_URL fails before the fixture can initialize. Preserve
    // that primary diagnostic rather than masking it with a teardown error.
    if (prisma) {
      await prisma.$disconnect();
    }
  }
});

describe('T3: direct database invariants for code semantics and evidence', () => {
  it('enforces code-defined rationale requirements while allowing an optional-rationale code', async () => {
    await expect(
      prisma.tailoringAssessment.create({
        data: assessmentData(requirements.requiresRationale, codes.requiresRationale, null),
      }),
    ).rejects.toThrow(/selected tailoring code requires a rationale/i);

    const optionalRationale = await prisma.tailoringAssessment.create({
      data: assessmentData(requirements.permitsNoRationale, codes.permitsNoRationale, null),
    });

    expect(optionalRationale.rationale).toBeNull();
    expect(optionalRationale.code).toBe(codes.permitsNoRationale);
  });

  it('rejects arbitrary retired vocabularies, including code-free manual writes, and malformed history roots from a direct writer', async () => {
    await expect(
      prisma.tailoringAssessment.create({
        data: assessmentData(
          requirements.inactiveScheme,
          codes.historical,
          null,
          uuidv7(),
          projectId,
          historicalTailoringSchemeId,
        ),
      }),
    ).rejects.toThrow(/active tailoring scheme or retain its exact predecessor code/i);

    await expect(
      prisma.tailoringAssessment.create({
        data: {
          ...assessmentData(
            requirements.inactiveScheme,
            codes.historical,
            null,
            uuidv7(),
            projectId,
            historicalTailoringSchemeId,
          ),
          code: null,
        },
      }),
    ).rejects.toThrow(/active tailoring scheme or retain its exact predecessor code/i);

    const codeFreeWithoutScheme = await prisma.tailoringAssessment.create({
      data: {
        ...assessmentData(
          requirements.inactiveScheme,
          codes.historical,
          null,
          uuidv7(),
          projectId,
          historicalTailoringSchemeId,
        ),
        tailoringSchemeId: null,
        code: null,
      },
    });
    expect(codeFreeWithoutScheme).toMatchObject({ tailoringSchemeId: null, code: null });

    const historicalCodeFreeAssessmentId = uuidv7();
    await prisma.$transaction(async (transaction) => {
      // Model a pre-T3 code-free row that still carries a retired scheme. The
      // actual successor below uses ordinary triggers, proving that the
      // historical-pair exception cannot retain this bare scheme id.
      await transaction.$executeRawUnsafe('ALTER TABLE tailoring_assessments DISABLE TRIGGER USER');
      await transaction.tailoringAssessment.create({
        data: {
          ...assessmentData(
            requirements.inactiveSchemeCodeFreeHistory,
            codes.historical,
            null,
            historicalCodeFreeAssessmentId,
            projectId,
            historicalTailoringSchemeId,
          ),
          code: null,
        },
      });
      await transaction.$executeRawUnsafe('ALTER TABLE tailoring_assessments ENABLE TRIGGER USER');
    });

    const supersededAt = new Date();
    await expect(
      prisma.$transaction(async (transaction) => {
        await transaction.tailoringAssessment.update({
          where: { id: historicalCodeFreeAssessmentId },
          data: { supersededAt },
        });
        await transaction.tailoringAssessment.create({
          data: {
            ...assessmentData(
              requirements.inactiveSchemeCodeFreeHistory,
              codes.historical,
              null,
              uuidv7(),
              projectId,
              historicalTailoringSchemeId,
            ),
            code: null,
            supersedesAssessmentId: historicalCodeFreeAssessmentId,
            adjudicatedAt: supersededAt,
          },
        });
      }),
    ).rejects.toThrow(/active tailoring scheme or retain its exact predecessor code/i);

    await expect(
      prisma.tailoringAssessment.create({
        data: {
          ...assessmentData(requirements.initiallySuperseded, codes.permitsNoRationale, null),
          supersededAt: new Date(),
        },
      }),
    ).rejects.toThrow(/must be created current/i);

    const selfReferenceId = uuidv7();
    await expect(
      prisma.tailoringAssessment.create({
        data: {
          ...assessmentData(
            requirements.selfReference,
            codes.permitsNoRationale,
            null,
            selfReferenceId,
          ),
          supersedesAssessmentId: selfReferenceId,
        },
      }),
    ).rejects.toThrow(/tailoring_assessments_not_self_superseding/i);
  });

  it('requires every direct retirement to create a current successor in the same cell', async () => {
    const assessment = await prisma.tailoringAssessment.create({
      data: assessmentData(requirements.orphanedSuccessor, codes.permitsNoRationale, null),
    });

    await expect(
      prisma.tailoringAssessment.update({
        where: { id: assessment.id },
        data: { supersededAt: new Date() },
      }),
    ).rejects.toThrow(/requires a current successor in the same matrix cell/i);
  });

  it('requires evidence to name the exact assessment and a release-provenance artifact, then accepts both atomically', async () => {
    const anchorAssessment = await prisma.tailoringAssessment.create({
      data: assessmentData(requirements.evidenceAnchor, codes.permitsNoRationale, null),
    });

    await expect(
      prisma.tailoringEvidenceLink.create({
        data: {
          id: uuidv7(),
          organizationId,
          projectId,
          sourceRequirementId: requirements.evidenceAnchor,
          tailoringAssessmentId: null,
          artifactDocumentRevisionId: sourceDocumentRevisionId,
          summary: 'A raw writer omitted the assessment identity.',
          sourceLabel: null,
        },
      }),
    ).rejects.toThrow(/must identify both its assessment and frozen artifact revision/i);

    await expect(
      prisma.tailoringEvidenceLink.create({
        data: {
          id: uuidv7(),
          organizationId,
          projectId,
          sourceRequirementId: requirements.evidenceAnchor,
          tailoringAssessmentId: anchorAssessment.id,
          artifactDocumentRevisionId: draftArtifactDocumentRevisionId,
          summary: 'A raw writer cited a draft artifact.',
          sourceLabel: null,
        },
      }),
    ).rejects.toThrow(/must cite a frozen document revision/i);

    // ARCHIVED is not enough on its own: an abandoned draft can move directly
    // there and remains editable because it never acquired release provenance.
    await prisma.documentRevision.update({
      where: { id: draftArtifactDocumentRevisionId },
      data: { state: 'ARCHIVED' },
    });
    await expect(
      prisma.documentRevision.update({
        where: { id: draftArtifactDocumentRevisionId },
        data: { contentHashDigest: 'c'.repeat(64) },
      }),
    ).resolves.toMatchObject({ id: draftArtifactDocumentRevisionId, releasedAt: null });
    await expect(
      prisma.tailoringEvidenceLink.create({
        data: {
          id: uuidv7(),
          organizationId,
          projectId,
          sourceRequirementId: requirements.evidenceAnchor,
          tailoringAssessmentId: anchorAssessment.id,
          artifactDocumentRevisionId: draftArtifactDocumentRevisionId,
          summary: 'A raw writer cited an archived but never released artifact.',
          sourceLabel: null,
        },
      }),
    ).rejects.toThrow(/must cite a frozen document revision with release provenance/i);

    await expect(
      prisma.tailoringEvidenceLink.create({
        data: {
          id: uuidv7(),
          organizationId,
          projectId,
          sourceRequirementId: requirements.evidenceMissing,
          tailoringAssessmentId: anchorAssessment.id,
          artifactDocumentRevisionId: sourceDocumentRevisionId,
          summary: 'A raw writer paired an assessment with the wrong requirement.',
          sourceLabel: null,
        },
      }),
    ).rejects.toMatchObject({ code: expect.stringMatching(/^P20(?:03|39)$/) });

    const evidenceWithoutLinkAssessmentId = uuidv7();
    await expect(
      prisma.$transaction(async (transaction) => {
        await transaction.tailoringAssessment.create({
          data: assessmentData(
            requirements.evidenceMissing,
            codes.requiresEvidence,
            'This code requires assessment-bound evidence.',
            evidenceWithoutLinkAssessmentId,
          ),
        });
      }),
    ).rejects.toThrow(/requires assessment-bound evidence/i);

    const assessmentId = uuidv7();
    const evidenceId = uuidv7();
    await prisma.$transaction(async (transaction) => {
      await transaction.tailoringAssessment.create({
        data: assessmentData(
          requirements.evidenceBound,
          codes.requiresEvidence,
          'The released artifact supports this adjudication.',
          assessmentId,
        ),
      });
      await transaction.tailoringEvidenceLink.create({
        data: {
          id: evidenceId,
          organizationId,
          projectId,
          sourceRequirementId: requirements.evidenceBound,
          tailoringAssessmentId: assessmentId,
          artifactDocumentRevisionId: sourceDocumentRevisionId,
          summary: 'Released synthetic source revision provides the supporting evidence.',
          sourceLabel: 'Synthetic source revision A',
        },
      });
    });

    await expect(
      prisma.tailoringEvidenceLink.findUniqueOrThrow({ where: { id: evidenceId } }),
    ).resolves.toMatchObject({
      tailoringAssessmentId: assessmentId,
      artifactDocumentRevisionId: sourceDocumentRevisionId,
    });

    // A released revision stays eligible after archival because its database-
    // owned release timestamp makes the artifact permanently immutable.
    await prisma.documentRevision.update({
      where: { id: sourceDocumentRevisionId },
      data: { state: 'ARCHIVED' },
    });
    await expect(
      prisma.tailoringEvidenceLink.create({
        data: {
          id: uuidv7(),
          organizationId,
          projectId,
          sourceRequirementId: requirements.evidenceAnchor,
          tailoringAssessmentId: anchorAssessment.id,
          artifactDocumentRevisionId: sourceDocumentRevisionId,
          summary: 'A released then archived artifact remains durable evidence.',
          sourceLabel: null,
        },
      }),
    ).resolves.toMatchObject({
      artifactDocumentRevisionId: sourceDocumentRevisionId,
      tailoringAssessmentId: anchorAssessment.id,
    });
  });
});

describe('T3: direct database invariants for gaps and closure actions', () => {
  it('seals a scheme code set after its atomic creation transaction', async () => {
    await prisma.$transaction(async (transaction) => {
      await transaction.tailoringScheme.create({
        data: {
          id: sealedSchemeId,
          organizationId,
          projectId,
          name: `T3 sealed vocabulary ${randomUUID().slice(0, 8)}`,
          description: 'A direct-writer fixture that proves a scheme code set cannot grow later.',
          isActive: false,
        },
      });
      await transaction.tailoringCode.create({
        data: {
          id: uuidv7(),
          organizationId,
          tailoringSchemeId: sealedSchemeId,
          codeId: 'T3-SEAL-INITIAL',
          label: 'Initial sealed code',
          definition: 'Created atomically with its immutable scheme vocabulary.',
          requiresRationale: false,
          requiresEvidence: false,
          countsAsGap: false,
          requiresExternalAcceptance: false,
          isTerminal: true,
        },
      });
    });

    await expect(
      prisma.tailoringCode.create({
        data: {
          id: uuidv7(),
          organizationId,
          tailoringSchemeId: sealedSchemeId,
          codeId: 'T3-SEAL-LATE',
          label: 'Late code',
          definition: 'Must be rejected because the vocabulary is already sealed.',
          requiresRationale: false,
          requiresEvidence: false,
          countsAsGap: false,
          requiresExternalAcceptance: false,
          isTerminal: true,
        },
      }),
    ).rejects.toThrow(/code set is sealed/i);
  });

  it('rejects a direct gap condition beyond its readable contract bound', async () => {
    const rationale = 'r'.repeat(12_001);

    await expect(
      prisma.$transaction(async (transaction) => {
        const assessmentId = uuidv7();
        await transaction.tailoringAssessment.create({
          data: assessmentData(requirements.gapMissing, codes.countsAsGap, rationale, assessmentId),
        });
        await transaction.gap.create({
          data: {
            id: uuidv7(),
            organizationId,
            projectId,
            sourceRequirementId: requirements.gapMissing,
            tailoringAssessmentId: assessmentId,
            condition: rationale,
            requiresExternalAcceptance: true,
          },
        });
      }),
    ).rejects.toThrow(/gaps_condition_max_length/i);
  });

  it('requires a durable, exact-condition gap for every gap-counting human assessment', async () => {
    await expect(
      prisma.$transaction(async (transaction) => {
        await transaction.tailoringAssessment.create({
          data: assessmentData(
            requirements.gapMissing,
            codes.countsAsGap,
            'A gap-counting assessment was written without its durable gap.',
          ),
        });
      }),
    ).rejects.toThrow(/gap-counting tailoring assessment requires a durable gap/i);

    await expect(
      prisma.$transaction(async (transaction) => {
        const assessmentId = uuidv7();
        await transaction.tailoringAssessment.create({
          data: assessmentData(
            requirements.gapMissing,
            codes.countsAsGap,
            'The gap condition must preserve this exact human rationale.',
            assessmentId,
          ),
        });
        await transaction.gap.create({
          data: {
            id: uuidv7(),
            organizationId,
            projectId,
            sourceRequirementId: requirements.gapMissing,
            tailoringAssessmentId: assessmentId,
            condition: 'The raw writer tried to substitute a different gap condition.',
            requiresExternalAcceptance: true,
          },
        });
      }),
    ).rejects.toThrow(/condition must exactly record its human assessment rationale/i);

    const ordinaryAssessment = await prisma.tailoringAssessment.create({
      data: assessmentData(requirements.notAGap, codes.permitsNoRationale, null),
    });

    await expect(
      prisma.gap.create({
        data: {
          id: uuidv7(),
          organizationId,
          projectId,
          sourceRequirementId: requirements.notAGap,
          tailoringAssessmentId: ordinaryAssessment.id,
          condition: 'A non-gap code must not produce a durable gap.',
          requiresExternalAcceptance: false,
        },
      }),
    ).rejects.toThrow(/must be caused by an assessment whose code counts as a gap/i);
  });

  it('starts every gap open and requires the assessment and gap to retire atomically', async () => {
    await expect(
      prisma.$transaction(async (transaction) => {
        const assessmentId = uuidv7();
        await transaction.tailoringAssessment.create({
          data: assessmentData(
            requirements.gapInitialState,
            codes.countsAsGap,
            'A raw insert must not bypass gap-closure preconditions.',
            assessmentId,
          ),
        });
        await transaction.gap.create({
          data: {
            id: uuidv7(),
            organizationId,
            projectId,
            sourceRequirementId: requirements.gapInitialState,
            tailoringAssessmentId: assessmentId,
            condition: 'A raw insert must not bypass gap-closure preconditions.',
            requiresExternalAcceptance: true,
            state: 'CLOSED',
            closedAt: new Date(),
            closedByPersonId: actorPersonId,
            closureRationale: 'A raw close should be rejected before it exists.',
            externalAcceptanceReference: 'SYN-INITIAL-CLOSE',
            externalAcceptedAt: new Date(),
          },
        });
      }),
    ).rejects.toThrow(/new gap must start OPEN/i);

    const { assessmentId, gapId } = await createExternalGap(requirements.gapSupersede);
    const closedAction = await createWorkItem(projectId, 'CLOSED');
    await prisma.gapWorkItem.create({
      data: {
        id: uuidv7(),
        organizationId,
        projectId,
        gapId,
        workItemId: closedAction.id,
        linkType: 'CLOSURE_ACTION',
      },
    });

    await expect(
      prisma.$transaction(async (transaction) => {
        await transaction.gap.update({
          where: { id: gapId },
          data: {
            state: 'CLOSED',
            closedAt: new Date(),
            closedByPersonId: actorPersonId,
            closureRationale: 'The action is closed, but reassessment changes the gap instead.',
            externalAcceptanceReference: 'SYN-SAME-TX-CLOSE',
            externalAcceptedAt: new Date(),
          },
        });
        await transaction.tailoringAssessment.update({
          where: { id: assessmentId },
          data: { supersededAt: new Date() },
        });
      }),
    ).rejects.toThrow(/must become SUPERSEDED, not CLOSED/i);

    await expect(
      prisma.gap.update({
        where: { id: gapId },
        data: { state: 'SUPERSEDED', supersededAt: new Date() },
      }),
    ).rejects.toThrow(/only after its originating assessment is superseded/i);

    await expect(
      prisma.tailoringAssessment.update({
        where: { id: assessmentId },
        data: { supersededAt: new Date() },
      }),
    ).rejects.toThrow(/cannot retain an open gap|requires a current successor/i);

    const actionReleasedBySupersession = await createWorkItem(projectId, 'DRAFT');
    await prisma.gapWorkItem.create({
      data: {
        id: uuidv7(),
        organizationId,
        projectId,
        gapId,
        workItemId: actionReleasedBySupersession.id,
        linkType: 'CLOSURE_ACTION',
      },
    });

    const { supersededGap, successor } = await prisma.$transaction(async (transaction) => {
      await transaction.tailoringAssessment.update({
        where: { id: assessmentId },
        data: { supersededAt: new Date() },
      });
      const supersededGap = await transaction.gap.update({
        where: { id: gapId },
        data: { state: 'SUPERSEDED', supersededAt: new Date() },
      });
      const successor = await transaction.tailoringAssessment.create({
        data: {
          ...assessmentData(requirements.gapSupersede, codes.permitsNoRationale, null),
          supersedesAssessmentId: assessmentId,
        },
      });
      return { supersededGap, successor };
    });

    expect(supersededGap).toMatchObject({ state: 'SUPERSEDED' });
    expect(successor.supersedesAssessmentId).toBe(assessmentId);
    await expect(
      prisma.workItem.update({
        where: { id: actionReleasedBySupersession.id },
        data: { state: 'CANCELLED', version: { increment: 1 } },
      }),
    ).resolves.toMatchObject({ state: 'CANCELLED' });
  });

  it('binds a successor gap to the predecessor assessment and its own project cell', async () => {
    const { assessmentId: lineageAssessmentId, gapId: lineageGapId } = await createExternalGap(
      requirements.gapLineage,
    );

    await expect(
      prisma.$transaction(async (transaction) => {
        await transaction.tailoringAssessment.update({
          where: { id: lineageAssessmentId },
          data: { supersededAt: new Date() },
        });
        await transaction.gap.update({
          where: { id: lineageGapId },
          data: { state: 'SUPERSEDED', supersededAt: new Date() },
        });
        const successorAssessmentId = uuidv7();
        await transaction.tailoringAssessment.create({
          data: {
            ...assessmentData(
              requirements.gapLineage,
              codes.countsAsGap,
              'A successor gap cannot discard its predecessor relation.',
              successorAssessmentId,
            ),
            supersedesAssessmentId: lineageAssessmentId,
          },
        });
        await transaction.gap.create({
          data: {
            id: uuidv7(),
            organizationId,
            projectId,
            sourceRequirementId: requirements.gapLineage,
            tailoringAssessmentId: successorAssessmentId,
            condition: 'A successor gap cannot discard its predecessor relation.',
            requiresExternalAcceptance: true,
          },
        });
      }),
    ).rejects.toThrow(/must retain the superseded gap from its predecessor assessment/i);

    await expect(
      prisma.$transaction(async (transaction) => {
        await transaction.tailoringAssessment.update({
          where: { id: lineageAssessmentId },
          data: { supersededAt: new Date() },
        });
        await transaction.gap.update({
          where: { id: lineageGapId },
          data: { state: 'SUPERSEDED', supersededAt: new Date() },
        });
        const severedAssessmentId = uuidv7();
        await transaction.tailoringAssessment.create({
          data: assessmentData(
            requirements.gapLineage,
            codes.countsAsGap,
            'A successor cannot sever the assessment history chain.',
            severedAssessmentId,
          ),
        });
        await transaction.gap.create({
          data: {
            id: uuidv7(),
            organizationId,
            projectId,
            sourceRequirementId: requirements.gapLineage,
            tailoringAssessmentId: severedAssessmentId,
            condition: 'A successor cannot sever the assessment history chain.',
            requiresExternalAcceptance: true,
          },
        });
      }),
    ).rejects.toThrow(/must name the retired assessment it replaces|requires a current successor/i);

    const { gapId: crossCellGapId } = await createExternalGap(requirements.gapCrossCellParent);

    await expect(
      prisma.$transaction(async (transaction) => {
        const assessmentId = uuidv7();
        await transaction.tailoringAssessment.create({
          data: assessmentData(
            requirements.gapCrossCellChild,
            codes.countsAsGap,
            'A gap cannot claim a predecessor from a different requirement cell.',
            assessmentId,
          ),
        });
        await transaction.gap.create({
          data: {
            id: uuidv7(),
            organizationId,
            projectId,
            sourceRequirementId: requirements.gapCrossCellChild,
            tailoringAssessmentId: assessmentId,
            condition: 'A gap cannot claim a predecessor from a different requirement cell.',
            requiresExternalAcceptance: true,
            supersedesGapId: crossCellGapId,
          },
        });
      }),
    ).rejects.toThrow(/must cite the superseded gap from its predecessor assessment/i);

    const { gapId: crossProjectGapId } = await createExternalGap(
      requirements.gapCrossProjectParent,
    );

    await expect(
      prisma.$transaction(async (transaction) => {
        const assessmentId = uuidv7();
        await transaction.tailoringAssessment.create({
          data: assessmentData(
            requirements.gapCrossProjectChild,
            codes.countsAsGap,
            'A gap cannot claim a predecessor from another project.',
            assessmentId,
            otherProjectId,
            otherTailoringSchemeId,
          ),
        });
        await transaction.gap.create({
          data: {
            id: uuidv7(),
            organizationId,
            projectId: otherProjectId,
            sourceRequirementId: requirements.gapCrossProjectChild,
            tailoringAssessmentId: assessmentId,
            condition: 'A gap cannot claim a predecessor from another project.',
            requiresExternalAcceptance: true,
            supersedesGapId: crossProjectGapId,
          },
        });
      }),
    ).rejects.toThrow(/must cite the superseded gap from its predecessor assessment/i);
  });

  it('serializes a concurrent closure-action link behind a committed gap close', async () => {
    const { gapId } = await createExternalGap(requirements.gapCloseLinkRace);
    const closedAction = await createWorkItem(projectId, 'CLOSED');
    const lateOpenAction = await createWorkItem(projectId, 'DRAFT');
    await prisma.gapWorkItem.create({
      data: {
        id: uuidv7(),
        organizationId,
        projectId,
        gapId,
        workItemId: closedAction.id,
        linkType: 'CLOSURE_ACTION',
      },
    });

    let releaseClose!: () => void;
    const permitClose = new Promise<void>((resolve) => {
      releaseClose = resolve;
    });
    let signalCloseLock!: () => void;
    const closeHasGapLock = new Promise<void>((resolve) => {
      signalCloseLock = resolve;
    });

    const closing = prisma.$transaction(async (transaction) => {
      await transaction.gap.update({
        where: { id: gapId },
        data: {
          state: 'CLOSED',
          closedAt: new Date(),
          closedByPersonId: actorPersonId,
          closureRationale: 'The pre-existing closure action is complete.',
          externalAcceptanceReference: 'SYN-RACE-ACCEPTANCE',
          externalAcceptedAt: new Date(),
        },
      });
      signalCloseLock();
      await permitClose;
    });

    await closeHasGapLock;

    let linkingBackendPid!: number;
    let signalLinkAttempt!: () => void;
    const linkAttempted = new Promise<void>((resolve) => {
      signalLinkAttempt = resolve;
    });
    const linking = prisma.$transaction(async (transaction) => {
      const [{ pid }] = await transaction.$queryRaw<Array<{ pid: number }>>`
        SELECT pg_backend_pid() AS pid
      `;
      linkingBackendPid = pid;
      signalLinkAttempt();
      return transaction.gapWorkItem.create({
        data: {
          id: uuidv7(),
          organizationId,
          projectId,
          gapId,
          workItemId: lateOpenAction.id,
          linkType: 'CLOSURE_ACTION',
        },
      });
    });

    await linkAttempted;
    await expect
      .poll(
        async () => {
          const [activity] = await prisma.$queryRaw<Array<{ waitEventType: string | null }>>`
            SELECT wait_event_type AS "waitEventType"
              FROM pg_stat_activity
             WHERE pid = ${linkingBackendPid}
          `;
          return activity?.waitEventType ?? null;
        },
        { timeout: 5_000 },
      )
      .toBe('Lock');

    releaseClose();
    await expect(closing).resolves.toBeUndefined();
    await expect(linking).rejects.toThrow(/Closure actions may be linked only to an open gap/i);
  });

  it('constrains closure actions to the gap project, requires completion, and requires external acceptance', async () => {
    const { gapId } = await createExternalGap(requirements.gapClosure);
    const otherProjectWorkItem = await createWorkItem(otherProjectId, 'CLOSED');

    await expect(
      prisma.gapWorkItem.create({
        data: {
          id: uuidv7(),
          organizationId,
          projectId,
          gapId,
          workItemId: otherProjectWorkItem.id,
          linkType: 'CLOSURE_ACTION',
        },
      }),
    ).rejects.toMatchObject({ code: expect.stringMatching(/^P20(?:03|39)$/) });

    const openAction = await createWorkItem(projectId, 'DRAFT');
    await prisma.gapWorkItem.create({
      data: {
        id: uuidv7(),
        organizationId,
        projectId,
        gapId,
        workItemId: openAction.id,
        linkType: 'CLOSURE_ACTION',
      },
    });

    await expect(
      prisma.$executeRaw`
        INSERT INTO gap_work_items (
          gap_work_item_id, organization_id, project_id, gap_id, work_item_id, link_type
        ) VALUES (
          ${uuidv7()}::uuid, ${organizationId}::uuid, ${projectId}::uuid,
          ${gapId}::uuid, ${openAction.id}::uuid, ${'NOT_A_CLOSURE_ACTION'}::"GapWorkItemLinkType"
        )
      `,
    ).rejects.toThrow(/invalid input value for enum/i);

    await expect(
      prisma.gap.update({
        where: { id: gapId },
        data: {
          state: 'CLOSED',
          closedAt: new Date(),
          closedByPersonId: actorPersonId,
          closureRationale: 'The action is not yet complete.',
          externalAcceptanceReference: 'SYN-EXTERNAL-001',
          externalAcceptedAt: new Date(),
        },
      }),
    ).rejects.toThrow(/Every linked closure action must be closed/i);

    await prisma.workItem.update({
      where: { id: openAction.id },
      data: { state: 'CLOSED', version: { increment: 1 } },
    });

    await expect(
      prisma.gap.update({
        where: { id: gapId },
        data: {
          state: 'CLOSED',
          closedAt: new Date(),
          closedByPersonId: actorPersonId,
          closureRationale: 'Every closure action is closed, but acceptance was omitted.',
        },
      }),
    ).rejects.toThrow(/requires a durable external acceptance reference/i);

    const closedGap = await prisma.gap.update({
      where: { id: gapId },
      data: {
        state: 'CLOSED',
        closedAt: new Date(),
        closedByPersonId: actorPersonId,
        closureRationale: 'The linked closure action completed and acceptance was recorded.',
        externalAcceptanceReference: 'SYN-EXTERNAL-002',
        externalAcceptedAt: new Date(),
      },
    });

    expect(closedGap).toMatchObject({
      state: 'CLOSED',
      requiresExternalAcceptance: true,
      externalAcceptanceReference: 'SYN-EXTERNAL-002',
    });
  });

  it('cannot link or later cancel a closure action in a way that strands an open gap', async () => {
    const { gapId } = await createExternalGap(requirements.gapCancellationGuard);
    const alreadyCancelled = await createWorkItem(projectId, 'CANCELLED');

    await expect(
      prisma.gapWorkItem.create({
        data: {
          id: uuidv7(),
          organizationId,
          projectId,
          gapId,
          workItemId: alreadyCancelled.id,
          linkType: 'CLOSURE_ACTION',
        },
      }),
    ).rejects.toThrow(/A cancelled work item cannot be linked as a closure action/i);

    const action = await createWorkItem(projectId, 'DRAFT');
    await prisma.gapWorkItem.create({
      data: {
        id: uuidv7(),
        organizationId,
        projectId,
        gapId,
        workItemId: action.id,
        linkType: 'CLOSURE_ACTION',
      },
    });

    await expect(
      prisma.workItem.update({ where: { id: action.id }, data: { state: 'CANCELLED' } }),
    ).rejects.toThrow(/A work item linked as a closure action cannot be cancelled/i);
    await expect(
      prisma.workItem.findUniqueOrThrow({ where: { id: action.id } }),
    ).resolves.toMatchObject({
      state: 'DRAFT',
    });

    await prisma.workItem.update({
      where: { id: action.id },
      data: { state: 'CLOSED', version: { increment: 1 } },
    });
    await expect(
      prisma.gap.update({
        where: { id: gapId },
        data: {
          state: 'CLOSED',
          closedAt: new Date(),
          closedByPersonId: actorPersonId,
          closureRationale: 'The protected closure action completed normally.',
          externalAcceptanceReference: 'SYN-CLOSURE-ACTION-GUARD',
          externalAcceptedAt: new Date(),
        },
      }),
    ).resolves.toMatchObject({ state: 'CLOSED' });
  });
});
