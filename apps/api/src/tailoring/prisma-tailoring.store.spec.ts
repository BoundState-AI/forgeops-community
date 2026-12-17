// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  MATRIX_REVISION_SNAPSHOT_FORMAT,
  MatrixRevisionSnapshotSchema,
  type NarrativeDocumentContent,
} from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import type { AuditService } from '../audit/audit.service';
import type { PrismaService } from '../infrastructure/database/prisma.service';
import type { PlannedRequirement } from './requirement-import';
import {
  depthByRequirementId,
  invalidNarrativeDocumentReference,
  parentFirst,
  PrismaTailoringStore,
  requiredId,
} from './prisma-tailoring.store';
import { NARRATIVE_DOCUMENT_ARTIFACT_RENDERER_VERSION } from './matrix-revision-artifacts';
import type {
  GapCloseWrite,
  GapWorkItemWrite,
  NarrativeDocumentCreateWrite,
  NarrativeDocumentUpdateWrite,
  ProjectScopeClaimWrite,
  RequirementSetWrite,
  TailoringAssessmentWrite,
  TailoringEvidenceWrite,
  TailoringSchemeActivationWrite,
  TailoringSchemeWrite,
  MatrixRevisionFreezeWrite,
} from './tailoring.store';

const ORGANIZATION_ID = '0190f000-0000-7000-8000-000000000001';
const PERSON_ID = '0190f000-0000-7000-8000-000000000021';
const PROJECT_ID = '0190f000-0000-7000-8000-000000000090';
const SOURCE_REQUIREMENT_ID = '0190f000-0000-7000-8000-000000000092';
const SCHEME_ID = '0190f000-0000-7000-8000-0000000000a1';
const PREVIOUS_SCHEME_ID = '0190f000-0000-7000-8000-0000000000a2';
const ASSESSMENT_ID = '0190f000-0000-7000-8000-0000000000b1';
const PREVIOUS_ASSESSMENT_ID = '0190f000-0000-7000-8000-0000000000b2';
const ARTIFACT_REVISION_ID = '0190f000-0000-7000-8000-0000000000c1';
const EVIDENCE_ID = '0190f000-0000-7000-8000-0000000000c2';
const GAP_ID = '0190f000-0000-7000-8000-0000000000e1';
const PREVIOUS_GAP_ID = '0190f000-0000-7000-8000-0000000000e2';
const GAP_WORK_ITEM_LINK_ID = '0190f000-0000-7000-8000-0000000000e3';
const WORK_ITEM_ID = '0190f000-0000-7000-8000-0000000000f1';
const REQUIREMENT_SET_ID = '0190f000-0000-7000-8000-0000000000d1';
const DOCUMENT_REVISION_ID = '0190f000-0000-7000-8000-0000000000d6';
const MATRIX_REVISION_ID = '0190f000-0000-7000-8000-0000000000f2';
const SECOND_SOURCE_REQUIREMENT_ID = '0190f000-0000-7000-8000-0000000000d7';
const THIRD_SOURCE_REQUIREMENT_ID = '0190f000-0000-7000-8000-0000000000d8';
const FIXED_DATE = new Date('2026-08-03T17:00:00.000Z');

function planned(ordinal: number, parentOrdinal: number | null = null): PlannedRequirement {
  return {
    ordinal,
    parentOrdinal,
    row: {
      sourceTag: `R-${String(ordinal)}`,
      verbatimText: `Requirement ${String(ordinal)}`,
      sourceModality: null,
      page: null,
      section: null,
      structuralKind: 'CLAUSE',
      offsetStart: null,
      offsetEnd: null,
      lineStart: null,
      lineEnd: null,
      parentSourceTag: null,
      additional: {},
    },
  };
}

function requirementSetWrite(requirements: PlannedRequirement[]): RequirementSetWrite {
  return {
    organizationId: ORGANIZATION_ID,
    documentRevisionId: '0190f000-0000-7000-8000-0000000000d1',
    sourceFileSha256: 'a'.repeat(64),
    sourceFileName: 'unit.csv',
    importedByPersonId: PERSON_ID,
    actorSessionId: null,
    requirements,
  };
}

function assessmentWrite(
  overrides: Partial<TailoringAssessmentWrite['assessment']> = {},
): TailoringAssessmentWrite {
  return {
    organizationId: ORGANIZATION_ID,
    actorPersonId: PERSON_ID,
    actorSessionId: null,
    assessment: {
      projectId: PROJECT_ID,
      sourceRequirementId: SOURCE_REQUIREMENT_ID,
      applicability: 'UNDETERMINED' as const,
      tailoringSchemeId: null,
      code: null,
      rationale: null,
      evidence: [],
      supersedesAssessmentId: null,
      applicabilityRequestId: overrides.applicabilityRequestId ?? null,
      ...overrides,
    },
  };
}

function auditRecorder() {
  return { record: vi.fn().mockResolvedValue(undefined) };
}

function storeWith(prisma: object, audit: object = auditRecorder()): PrismaTailoringStore {
  return new PrismaTailoringStore(prisma as PrismaService, audit as AuditService);
}

function transactionalStore(transaction: object, audit = auditRecorder()) {
  const transactionClient = {
    // T3 mutation paths lock the parent record before inspecting it. Most unit
    // cases exercise outcomes after that lock, so provide a harmless default
    // while individual tests can still replace it with a stricter mock.
    $executeRaw: vi.fn().mockResolvedValue(0),
    $queryRaw: vi.fn().mockResolvedValue([{ id: ASSESSMENT_ID }]),
    tailoringScheme: {
      findFirst: vi.fn().mockResolvedValue({ id: SCHEME_ID, isActive: true }),
    },
    ...transaction,
  };
  const prisma = {
    $transaction: vi.fn(async (callback: (value: typeof transactionClient) => unknown) =>
      callback(transactionClient),
    ),
  };

  return { store: storeWith(prisma, audit), prisma, audit, transaction: transactionClient };
}

function storedAssessment(overrides: Record<string, unknown> = {}) {
  return {
    id: ASSESSMENT_ID,
    organizationId: ORGANIZATION_ID,
    projectId: PROJECT_ID,
    sourceRequirementId: SOURCE_REQUIREMENT_ID,
    applicability: 'APPLICABLE',
    tailoringSchemeId: SCHEME_ID,
    code: 'GAP',
    rationale: 'The requirement is not met in this project.',
    adjudicatedByPersonId: PERSON_ID,
    adjudicatedAt: FIXED_DATE,
    supersedesAssessmentId: null,
    supersededAt: null,
    applicabilityRequestId: null,
    assistantRunId: null,
    assistantProposalId: null,
    ...overrides,
  };
}

function storedScheme(overrides: Record<string, unknown> = {}) {
  return {
    id: SCHEME_ID,
    projectId: PROJECT_ID,
    name: 'Baseline scheme',
    description: 'The project baseline.',
    isActive: true,
    createdAt: FIXED_DATE,
    ...overrides,
  };
}

function storedCode(overrides: Record<string, unknown> = {}) {
  return {
    id: '0190f000-0000-7000-8000-0000000000a3',
    organizationId: ORGANIZATION_ID,
    tailoringSchemeId: SCHEME_ID,
    codeId: 'GAP',
    label: 'Gap requiring closure',
    definition: 'The project has not met this requirement.',
    requiresRationale: true,
    requiresEvidence: true,
    countsAsGap: true,
    requiresExternalAcceptance: true,
    isTerminal: false,
    ...overrides,
  };
}

function storedEvidence(overrides: Record<string, unknown> = {}) {
  return {
    id: EVIDENCE_ID,
    projectId: PROJECT_ID,
    sourceRequirementId: SOURCE_REQUIREMENT_ID,
    tailoringAssessmentId: ASSESSMENT_ID,
    artifactDocumentRevisionId: ARTIFACT_REVISION_ID,
    summary: 'The frozen verification report shows the current implementation.',
    sourceLabel: 'Verification report',
    ...overrides,
  };
}

function storedGap(overrides: Record<string, unknown> = {}) {
  return {
    id: GAP_ID,
    organizationId: ORGANIZATION_ID,
    projectId: PROJECT_ID,
    sourceRequirementId: SOURCE_REQUIREMENT_ID,
    tailoringAssessmentId: ASSESSMENT_ID,
    condition: 'The requirement is not met in this project.',
    requiresExternalAcceptance: true,
    state: 'OPEN',
    supersedesGapId: null,
    supersededAt: null,
    closedAt: null,
    closedByPersonId: null,
    closureRationale: null,
    externalAcceptanceReference: null,
    externalAcceptedAt: null,
    createdAt: FIXED_DATE,
    ...overrides,
  };
}

function storedGapWorkItem(overrides: Record<string, unknown> = {}) {
  return {
    id: GAP_WORK_ITEM_LINK_ID,
    gapId: GAP_ID,
    workItemId: WORK_ITEM_ID,
    linkType: 'CLOSURE_ACTION',
    createdAt: FIXED_DATE,
    ...overrides,
  };
}

function storedArtifact(overrides: Record<string, unknown> = {}) {
  return {
    id: ARTIFACT_REVISION_ID,
    revisionLabel: 'R1',
    contentHashAlgorithm: 'SHA-256',
    contentHashDigest: 'b'.repeat(64),
    document: {
      documentNumber: 'VR-001',
      title: 'Verification report',
    },
    ...overrides,
  };
}

function matrixRequirement(overrides: Record<string, unknown> = {}) {
  return {
    id: SOURCE_REQUIREMENT_ID,
    organizationId: ORGANIZATION_ID,
    requirementSetId: REQUIREMENT_SET_ID,
    documentRevisionId: DOCUMENT_REVISION_ID,
    sourceTag: 'T3-1',
    verbatimText: 'The synthetic project shall retain its qualification evidence.',
    sourceModality: 'shall',
    locatorPage: 1,
    locatorSection: 'T3.1',
    locatorAdditional: {},
    parentId: null,
    ordinal: 0,
    provenance: 'STRUCTURED_IMPORT',
    createdAt: FIXED_DATE,
    assessments: [],
    ...overrides,
  };
}

function schemeWrite(overrides: Partial<TailoringSchemeWrite> = {}): TailoringSchemeWrite {
  return {
    organizationId: ORGANIZATION_ID,
    actorPersonId: PERSON_ID,
    actorSessionId: null,
    request: {
      projectId: PROJECT_ID,
      name: 'Baseline scheme',
      description: 'The project baseline.',
      activate: true,
      codes: [
        {
          id: 'GAP',
          label: 'Gap requiring closure',
          definition: 'The project has not met this requirement.',
          requiresRationale: true,
          requiresEvidence: true,
          countsAsGap: true,
          requiresExternalAcceptance: true,
          isTerminal: false,
        },
      ],
    },
    ...overrides,
  };
}

function activationWrite(
  overrides: Partial<TailoringSchemeActivationWrite> = {},
): TailoringSchemeActivationWrite {
  return {
    organizationId: ORGANIZATION_ID,
    actorPersonId: PERSON_ID,
    actorSessionId: null,
    projectId: PROJECT_ID,
    tailoringSchemeId: SCHEME_ID,
    ...overrides,
  };
}

function scopeClaimWrite(overrides: Partial<ProjectScopeClaimWrite> = {}): ProjectScopeClaimWrite {
  return {
    organizationId: ORGANIZATION_ID,
    actorPersonId: PERSON_ID,
    actorSessionId: null,
    request: {
      projectId: PROJECT_ID,
      sourceRequirementId: null,
      statement: 'The product is deployed in an isolated test environment.',
      sourceLabel: 'Project plan',
    },
    ...overrides,
  };
}

function evidenceWrite(overrides: Partial<TailoringEvidenceWrite> = {}): TailoringEvidenceWrite {
  return {
    organizationId: ORGANIZATION_ID,
    actorPersonId: PERSON_ID,
    actorSessionId: null,
    tailoringAssessmentId: ASSESSMENT_ID,
    request: {
      artifactDocumentRevisionId: ARTIFACT_REVISION_ID,
      summary: 'The frozen verification report shows the current implementation.',
      sourceLabel: 'Verification report',
    },
    ...overrides,
  };
}

function gapWorkItemWrite(overrides: Partial<GapWorkItemWrite> = {}): GapWorkItemWrite {
  return {
    organizationId: ORGANIZATION_ID,
    actorPersonId: PERSON_ID,
    actorSessionId: null,
    gapId: GAP_ID,
    request: {
      projectId: PROJECT_ID,
      workItemId: WORK_ITEM_ID,
      linkType: 'CLOSURE_ACTION',
    },
    ...overrides,
  };
}

function gapCloseWrite(overrides: Partial<GapCloseWrite> = {}): GapCloseWrite {
  return {
    organizationId: ORGANIZATION_ID,
    actorPersonId: PERSON_ID,
    actorSessionId: null,
    gapId: GAP_ID,
    request: {
      closureRationale: 'The linked verification action is complete.',
      externalAcceptanceReference: 'ACCEPT-42',
      externalAcceptedAt: FIXED_DATE.toISOString(),
    },
    ...overrides,
  };
}

function storedMatrixRevision(overrides: Record<string, unknown> = {}) {
  return {
    id: MATRIX_REVISION_ID,
    organizationId: ORGANIZATION_ID,
    projectId: PROJECT_ID,
    requirementSetId: REQUIREMENT_SET_ID,
    sourceDocumentRevisionId: DOCUMENT_REVISION_ID,
    snapshotFormatVersion: MATRIX_REVISION_SNAPSHOT_FORMAT,
    snapshot: {
      format: MATRIX_REVISION_SNAPSHOT_FORMAT,
      context: {
        organizationId: ORGANIZATION_ID,
        program: {
          id: '0190f000-0000-7000-8000-000000000094',
          name: 'Synthetic program',
        },
        project: { id: PROJECT_ID, name: 'Synthetic project' },
        requirementSet: {
          id: REQUIREMENT_SET_ID,
          sourceFileSha256: 'a'.repeat(64),
          sourceFileName: 'synthetic.csv',
          requirementCount: 0,
          importedAt: FIXED_DATE.toISOString(),
        },
        sourceDocumentRevision: {
          id: DOCUMENT_REVISION_ID,
          document: {
            id: '0190f000-0000-7000-8000-000000000095',
            documentNumber: 'SPEC-001',
            title: 'Synthetic source',
          },
          revisionLabel: 'A',
          state: 'RELEASED',
          releasedAt: FIXED_DATE.toISOString(),
          contentHashAlgorithm: 'SHA-256',
          contentHashDigest: 'b'.repeat(64),
        },
      },
      requirements: [],
    },
    snapshotSha256: 'c'.repeat(64),
    capturedByPersonId: PERSON_ID,
    capturedAt: FIXED_DATE,
    ...overrides,
  };
}

function storedMatrixRevisionArtifact(overrides: Record<string, unknown> = {}) {
  return {
    id: '0190f000-0000-7000-8000-000000000096',
    matrixRevisionId: MATRIX_REVISION_ID,
    format: 'CSV',
    content: Buffer.from('frozen matrix export'),
    contentSha256: 'd'.repeat(64),
    rendererVersion: 'forgeops.matrix-artifacts/v1',
    createdAt: FIXED_DATE,
    ...overrides,
  };
}

const NARRATIVE_DOCUMENT_DRAFT_ID = '0190f000-0000-7000-8000-0000000000f3';
const NARRATIVE_DOCUMENT_ARTIFACT_ID = '0190f000-0000-7000-8000-0000000000f4';
const FROZEN_GAP_ID = '0190f000-0000-7000-8000-0000000000f5';

function implementationGuideContent(
  overrides: Record<string, unknown> = {},
): NarrativeDocumentContent {
  return {
    kind: 'IMPLEMENTATION_GUIDE',
    title: 'Requirement implementation guide',
    purpose: null,
    translationRules: null,
    requirementNarratives: [],
    ...overrides,
  } as NarrativeDocumentContent;
}

function closureRoadmapContent(overrides: Record<string, unknown> = {}): NarrativeDocumentContent {
  return {
    kind: 'CLOSURE_ROADMAP',
    title: 'Gap closure roadmap',
    managementObjective: null,
    releaseGates: null,
    criticalPath: null,
    firstTenDays: null,
    programControls: null,
    gates: [],
    ...overrides,
  } as NarrativeDocumentContent;
}

function storedNarrativeDocumentDraft(overrides: Record<string, unknown> = {}) {
  return {
    id: NARRATIVE_DOCUMENT_DRAFT_ID,
    organizationId: ORGANIZATION_ID,
    matrixRevisionId: MATRIX_REVISION_ID,
    kind: 'IMPLEMENTATION_GUIDE',
    version: 1,
    content: implementationGuideContent(),
    createdByPersonId: PERSON_ID,
    createdAt: FIXED_DATE,
    updatedByPersonId: PERSON_ID,
    updatedAt: FIXED_DATE,
    ...overrides,
  };
}

function storedNarrativeDocumentArtifact(overrides: Record<string, unknown> = {}) {
  return {
    id: NARRATIVE_DOCUMENT_ARTIFACT_ID,
    narrativeDocumentDraftId: NARRATIVE_DOCUMENT_DRAFT_ID,
    version: 1,
    format: 'DOCX',
    content: Buffer.from('frozen narrative docx'),
    contentSha256: 'e'.repeat(64),
    rendererVersion: NARRATIVE_DOCUMENT_ARTIFACT_RENDERER_VERSION,
    createdAt: FIXED_DATE,
    ...overrides,
  };
}

function narrativeDocumentCreateWrite(
  overrides: Partial<NarrativeDocumentCreateWrite> = {},
): NarrativeDocumentCreateWrite {
  return {
    organizationId: ORGANIZATION_ID,
    actorPersonId: PERSON_ID,
    actorSessionId: null,
    matrixRevisionId: MATRIX_REVISION_ID,
    kind: 'IMPLEMENTATION_GUIDE',
    ...overrides,
  };
}

function narrativeDocumentUpdateWrite(
  overrides: Partial<NarrativeDocumentUpdateWrite> = {},
): NarrativeDocumentUpdateWrite {
  return {
    organizationId: ORGANIZATION_ID,
    actorPersonId: PERSON_ID,
    actorSessionId: null,
    narrativeDocumentDraftId: NARRATIVE_DOCUMENT_DRAFT_ID,
    request: {
      expectedVersion: 1,
      content: implementationGuideContent({ title: 'Updated implementation guide' }),
    },
    ...overrides,
  };
}

function matrixRevisionFreezeWrite(
  overrides: Partial<MatrixRevisionFreezeWrite> = {},
): MatrixRevisionFreezeWrite {
  return {
    organizationId: ORGANIZATION_ID,
    actorPersonId: PERSON_ID,
    actorSessionId: null,
    request: { projectId: PROJECT_ID, requirementSetId: REQUIREMENT_SET_ID },
    ...overrides,
  };
}

describe('PrismaTailoringStore import invariants', () => {
  it('uses a bounded bulk-import transaction timeout', async () => {
    const audit = auditRecorder();
    const { store, prisma } = transactionalStore(
      {
        requirementSet: { create: vi.fn() },
        sourceRequirement: { createMany: vi.fn() },
      },
      audit,
    );

    await store.createRequirementSet(requirementSetWrite([planned(0)]));

    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), { timeout: 30_000 });
    expect(audit.record).toHaveBeenCalledOnce();
  });

  it('orders parents before children without changing source ordinals', () => {
    const ordered = parentFirst([planned(0, 2), planned(1, 2), planned(2)]);

    expect(ordered.map((item) => item.ordinal)).toEqual([2, 0, 1]);
  });

  it('surfaces invalid persisted commands rather than constructing a partial import', () => {
    expect(() => requiredId(new Map(), 42)).toThrow('missing ordinal 42');
    expect(() => parentFirst([planned(0), planned(0)])).toThrow('repeats ordinal 0');
    expect(() => parentFirst([planned(0, 1)])).toThrow('missing parent ordinal 1');
    expect(() => parentFirst([planned(0, 1), planned(1, 0)])).toThrow('parent cycle');
  });

  it('rejects a duplicate ordinal before opening an import transaction', async () => {
    const prisma = { $transaction: vi.fn() };

    await expect(
      storeWith(prisma).createRequirementSet(requirementSetWrite([planned(0), planned(0)])),
    ).rejects.toThrow('repeats ordinal 0');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('does not relabel an unknown or operational import failure as idempotency', async () => {
    const operationalFailure = new Error('database unavailable');
    const unknownPrisma = {
      $transaction: vi.fn().mockRejectedValue(operationalFailure),
      requirementSet: { findFirst: vi.fn() },
    };

    await expect(
      storeWith(unknownPrisma).createRequirementSet(requirementSetWrite([planned(0)])),
    ).rejects.toBe(operationalFailure);
    expect(unknownPrisma.requirementSet.findFirst).not.toHaveBeenCalled();

    const uniqueFailure = { code: 'P2002' };
    const noWinner = {
      $transaction: vi.fn().mockRejectedValue(uniqueFailure),
      requirementSet: { findFirst: vi.fn().mockResolvedValue(null) },
    };

    await expect(
      storeWith(noWinner).createRequirementSet(requirementSetWrite([planned(0)])),
    ).rejects.toBe(uniqueFailure);
  });
});

describe('PrismaTailoringStore matrix depth invariants', () => {
  it('computes depth from a child-first source order without recursion', () => {
    const depths = depthByRequirementId([
      { id: 'child', parentId: 'root' },
      { id: 'root', parentId: null },
      { id: 'leaf', parentId: 'child' },
    ] as never);

    expect([...depths.entries()]).toEqual([
      ['root', 0],
      ['child', 1],
      ['leaf', 2],
    ]);
  });

  it('refuses corrupted parent cycles and cross-set parents instead of rendering a false tree', () => {
    expect(() =>
      depthByRequirementId([
        { id: 'A', parentId: 'B' },
        { id: 'B', parentId: 'A' },
      ] as never),
    ).toThrow('parent cycle');
    expect(() => depthByRequirementId([{ id: 'A', parentId: 'missing' }] as never)).toThrow(
      'parent outside the selected set',
    );
  });
});

describe('PrismaTailoringStore T3 matrix projections', () => {
  it('attaches code semantics, current evidence, and typed closure actions without inventing missing values', async () => {
    const secondAssessment = storedAssessment({
      id: PREVIOUS_ASSESSMENT_ID,
      sourceRequirementId: SECOND_SOURCE_REQUIREMENT_ID,
      code: 'UNKNOWN_CODE',
      rationale: 'This current assessment intentionally has no code definition in the projection.',
    });
    const secondGapId = '0190f000-0000-7000-8000-0000000000e4';
    const secondEvidenceId = '0190f000-0000-7000-8000-0000000000c3';
    const secondClosureActionId = '0190f000-0000-7000-8000-0000000000e5';
    const prisma = {
      project: { findFirst: vi.fn().mockResolvedValue({ id: PROJECT_ID }) },
      sourceRequirement: {
        findMany: vi.fn().mockResolvedValue([
          matrixRequirement({ assessments: [storedAssessment()] }),
          matrixRequirement({
            id: SECOND_SOURCE_REQUIREMENT_ID,
            sourceTag: 'T3-2',
            locatorPage: 2,
            locatorSection: 'T3.2',
            ordinal: 1,
            assessments: [secondAssessment],
          }),
          matrixRequirement({
            id: THIRD_SOURCE_REQUIREMENT_ID,
            sourceTag: 'T3-3',
            locatorPage: 3,
            locatorSection: 'T3.3',
            ordinal: 2,
          }),
        ]),
      },
      tailoringCode: { findMany: vi.fn().mockResolvedValue([storedCode()]) },
      requirementStatusAxisRecord: { findMany: vi.fn().mockResolvedValue([]) },
      tailoringEvidenceLink: {
        findMany: vi.fn().mockResolvedValue([
          storedEvidence({
            id: '0190f000-0000-7000-8000-0000000000c4',
            tailoringAssessmentId: null,
          }),
          storedEvidence(),
          storedEvidence({ id: secondEvidenceId, summary: 'A second exact artifact annotation.' }),
        ]),
      },
      gap: {
        findMany: vi.fn().mockResolvedValue([
          storedGap(),
          storedGap({
            id: secondGapId,
            sourceRequirementId: SECOND_SOURCE_REQUIREMENT_ID,
            tailoringAssessmentId: PREVIOUS_ASSESSMENT_ID,
            condition: secondAssessment.rationale,
            requiresExternalAcceptance: false,
          }),
        ]),
      },
      gapWorkItem: {
        findMany: vi.fn().mockResolvedValue([
          storedGapWorkItem(),
          storedGapWorkItem({
            id: secondClosureActionId,
            workItemId: '0190f000-0000-7000-8000-0000000000f2',
          }),
        ]),
      },
    };

    const rows = await storeWith(prisma).matrix(ORGANIZATION_ID, {
      projectId: PROJECT_ID,
      requirementSetId: REQUIREMENT_SET_ID,
    });

    expect(rows).toMatchObject([
      {
        requirement: { id: SOURCE_REQUIREMENT_ID },
        assessment: { id: ASSESSMENT_ID, code: 'GAP' },
        assessmentCode: { id: 'GAP', countsAsGap: true },
        evidenceLinks: [
          { id: EVIDENCE_ID, tailoringAssessmentId: ASSESSMENT_ID },
          { id: secondEvidenceId, tailoringAssessmentId: ASSESSMENT_ID },
        ],
        gap: {
          id: GAP_ID,
          closureActions: [
            { id: GAP_WORK_ITEM_LINK_ID, linkType: 'CLOSURE_ACTION' },
            { id: secondClosureActionId, linkType: 'CLOSURE_ACTION' },
          ],
        },
      },
      {
        requirement: { id: SECOND_SOURCE_REQUIREMENT_ID },
        assessment: { id: PREVIOUS_ASSESSMENT_ID, code: 'UNKNOWN_CODE' },
        assessmentCode: null,
        evidenceLinks: [],
        gap: { id: secondGapId, closureActions: [] },
      },
      {
        requirement: { id: THIRD_SOURCE_REQUIREMENT_ID },
        assessment: null,
        assessmentCode: null,
        evidenceLinks: [],
        gap: null,
      },
    ]);
  });
});

describe('PrismaTailoringStore assessment conflict outcomes', () => {
  function assessmentStore(options: {
    project?: boolean;
    requirement?: boolean;
    current?: { id: string } | null;
    retiredCount?: number;
    replacement?: { id: string } | null;
  }): PrismaTailoringStore {
    const current = options.current ?? null;
    const transaction = {
      project: {
        findFirst: vi.fn().mockResolvedValue(options.project === false ? null : { id: PROJECT_ID }),
      },
      sourceRequirement: {
        findFirst: vi
          .fn()
          .mockResolvedValue(options.requirement === false ? null : { id: SOURCE_REQUIREMENT_ID }),
      },
      $executeRaw: vi.fn().mockResolvedValue(0),
      tailoringAssessment: {
        findFirst: vi
          .fn()
          .mockResolvedValueOnce(current)
          .mockResolvedValue(options.replacement ?? null),
        updateMany: vi.fn().mockResolvedValue({ count: options.retiredCount ?? 1 }),
      },
    };

    return storeWith({
      $transaction: vi.fn(async (callback: (value: typeof transaction) => unknown) =>
        callback(transaction),
      ),
    });
  }

  it('returns not found before attempting to lock a missing matrix cell', async () => {
    await expect(
      assessmentStore({ project: false }).recordAssessment(assessmentWrite()),
    ).resolves.toEqual({ kind: 'NOT_FOUND' });
    await expect(
      assessmentStore({ requirement: false }).recordAssessment(assessmentWrite()),
    ).resolves.toEqual({ kind: 'NOT_FOUND' });
  });

  it('reports a supplied predecessor on an empty cell as a typed conflict', async () => {
    await expect(
      assessmentStore({ current: null }).recordAssessment(
        assessmentWrite({ supersedesAssessmentId: '0190f000-0000-7000-8000-000000000099' }),
      ),
    ).resolves.toEqual({ kind: 'PREDECESSOR_CONFLICT', currentAssessmentId: null });
  });

  it('reports a lost compare-and-set with the replacement it can observe', async () => {
    await expect(
      assessmentStore({
        current: { id: 'current' },
        retiredCount: 0,
        replacement: { id: 'replacement' },
      }).recordAssessment(assessmentWrite({ supersedesAssessmentId: 'current' })),
    ).resolves.toEqual({ kind: 'PREDECESSOR_CONFLICT', currentAssessmentId: 'replacement' });

    await expect(
      assessmentStore({
        current: { id: 'current' },
        retiredCount: 0,
        replacement: null,
      }).recordAssessment(assessmentWrite({ supersedesAssessmentId: 'current' })),
    ).resolves.toEqual({ kind: 'PREDECESSOR_CONFLICT', currentAssessmentId: null });
  });
});

describe('PrismaTailoringStore semantic assessment writes', () => {
  it('refuses an arbitrary inactive scheme before it can supersede the current assessment', async () => {
    const transaction = {
      project: { findFirst: vi.fn().mockResolvedValue({ id: PROJECT_ID }) },
      sourceRequirement: { findFirst: vi.fn().mockResolvedValue({ id: SOURCE_REQUIREMENT_ID }) },
      $executeRaw: vi.fn().mockResolvedValue(0),
      tailoringAssessment: {
        findFirst: vi.fn().mockResolvedValue({
          id: PREVIOUS_ASSESSMENT_ID,
          tailoringSchemeId: PREVIOUS_SCHEME_ID,
          code: 'HISTORICAL',
        }),
        updateMany: vi.fn(),
      },
      tailoringScheme: {
        findFirst: vi.fn().mockResolvedValue({ id: SCHEME_ID, isActive: false }),
      },
      tailoringCode: {
        findFirst: vi.fn().mockResolvedValue({
          countsAsGap: false,
          requiresExternalAcceptance: false,
        }),
      },
    };

    await expect(
      transactionalStore(transaction).store.recordAssessment(
        assessmentWrite({
          tailoringSchemeId: SCHEME_ID,
          code: 'GAP',
          supersedesAssessmentId: PREVIOUS_ASSESSMENT_ID,
        }),
      ),
    ).resolves.toEqual({ kind: 'CODE_UNAVAILABLE' });
    expect(transaction.tailoringAssessment.updateMany).not.toHaveBeenCalled();
  });

  it('refuses a code-free inactive scheme even when it matches the current assessment scheme', async () => {
    const transaction = {
      project: { findFirst: vi.fn().mockResolvedValue({ id: PROJECT_ID }) },
      sourceRequirement: { findFirst: vi.fn().mockResolvedValue({ id: SOURCE_REQUIREMENT_ID }) },
      $executeRaw: vi.fn().mockResolvedValue(0),
      tailoringAssessment: {
        findFirst: vi.fn().mockResolvedValue({
          id: PREVIOUS_ASSESSMENT_ID,
          tailoringSchemeId: PREVIOUS_SCHEME_ID,
          code: null,
        }),
        updateMany: vi.fn(),
      },
      tailoringScheme: {
        findFirst: vi.fn().mockResolvedValue({ id: PREVIOUS_SCHEME_ID, isActive: false }),
      },
    };

    await expect(
      transactionalStore(transaction).store.recordAssessment(
        assessmentWrite({
          tailoringSchemeId: PREVIOUS_SCHEME_ID,
          code: null,
          supersedesAssessmentId: PREVIOUS_ASSESSMENT_ID,
        }),
      ),
    ).resolves.toEqual({ kind: 'CODE_UNAVAILABLE' });
    expect(transaction.tailoringAssessment.updateMany).not.toHaveBeenCalled();
  });

  it('does not retire a current assessment when the selected code disappears after preflight', async () => {
    const transaction = {
      project: { findFirst: vi.fn().mockResolvedValue({ id: PROJECT_ID }) },
      sourceRequirement: { findFirst: vi.fn().mockResolvedValue({ id: SOURCE_REQUIREMENT_ID }) },
      $executeRaw: vi.fn().mockResolvedValue(0),
      tailoringAssessment: {
        findFirst: vi.fn().mockResolvedValue({
          id: PREVIOUS_ASSESSMENT_ID,
          tailoringSchemeId: SCHEME_ID,
          code: 'GAP',
        }),
        updateMany: vi.fn(),
      },
      tailoringScheme: {
        findFirst: vi.fn().mockResolvedValue({ id: SCHEME_ID, isActive: true }),
      },
      // A scheme can remain active while a code lookup loses a race with a
      // controlled vocabulary change. Reject before retiring the predecessor.
      tailoringCode: { findFirst: vi.fn().mockResolvedValue(null) },
    };

    await expect(
      transactionalStore(transaction).store.recordAssessment(
        assessmentWrite({
          tailoringSchemeId: SCHEME_ID,
          code: 'GAP',
          supersedesAssessmentId: PREVIOUS_ASSESSMENT_ID,
        }),
      ),
    ).resolves.toEqual({ kind: 'CODE_UNAVAILABLE' });
    expect(transaction.tailoringAssessment.updateMany).not.toHaveBeenCalled();
  });

  it('allows an active scheme to remain attached to a code-free manual assessment', async () => {
    const transaction = {
      project: { findFirst: vi.fn().mockResolvedValue({ id: PROJECT_ID }) },
      sourceRequirement: { findFirst: vi.fn().mockResolvedValue({ id: SOURCE_REQUIREMENT_ID }) },
      $executeRaw: vi.fn().mockResolvedValue(0),
      tailoringAssessment: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi
          .fn()
          .mockResolvedValue(storedAssessment({ tailoringSchemeId: SCHEME_ID, code: null })),
      },
      tailoringScheme: {
        findFirst: vi.fn().mockResolvedValue({ id: SCHEME_ID, isActive: true }),
      },
    };

    await expect(
      transactionalStore(transaction).store.recordAssessment(
        assessmentWrite({ tailoringSchemeId: SCHEME_ID, code: null }),
      ),
    ).resolves.toMatchObject({
      kind: 'RECORDED',
      assessment: { tailoringSchemeId: SCHEME_ID, code: null },
    });
  });

  it('permits only the exact current historical pair during a deliberate supersession', async () => {
    const transaction = {
      project: { findFirst: vi.fn().mockResolvedValue({ id: PROJECT_ID }) },
      sourceRequirement: { findFirst: vi.fn().mockResolvedValue({ id: SOURCE_REQUIREMENT_ID }) },
      $executeRaw: vi.fn().mockResolvedValue(0),
      tailoringAssessment: {
        findFirst: vi.fn().mockResolvedValue({
          id: PREVIOUS_ASSESSMENT_ID,
          tailoringSchemeId: PREVIOUS_SCHEME_ID,
          code: 'HISTORICAL',
        }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        create: vi.fn().mockResolvedValue(
          storedAssessment({
            tailoringSchemeId: PREVIOUS_SCHEME_ID,
            code: 'HISTORICAL',
            supersedesAssessmentId: PREVIOUS_ASSESSMENT_ID,
          }),
        ),
      },
      tailoringScheme: {
        findFirst: vi.fn().mockResolvedValue({ id: PREVIOUS_SCHEME_ID, isActive: false }),
      },
      tailoringCode: {
        findFirst: vi.fn().mockResolvedValue({
          countsAsGap: false,
          requiresExternalAcceptance: false,
        }),
      },
      gap: { findFirst: vi.fn().mockResolvedValue(null), update: vi.fn(), create: vi.fn() },
    };

    await expect(
      transactionalStore(transaction).store.recordAssessment(
        assessmentWrite({
          tailoringSchemeId: PREVIOUS_SCHEME_ID,
          code: 'HISTORICAL',
          rationale: 'The historic classification remains the deliberate judgement.',
          supersedesAssessmentId: PREVIOUS_ASSESSMENT_ID,
        }),
      ),
    ).resolves.toMatchObject({
      kind: 'RECORDED',
      assessment: {
        tailoringSchemeId: PREVIOUS_SCHEME_ID,
        code: 'HISTORICAL',
      },
    });
  });

  it('records artifact-bound evidence and opens a durable gap in the assessment transaction', async () => {
    const transaction = {
      project: { findFirst: vi.fn().mockResolvedValue({ id: PROJECT_ID }) },
      sourceRequirement: { findFirst: vi.fn().mockResolvedValue({ id: SOURCE_REQUIREMENT_ID }) },
      $executeRaw: vi.fn().mockResolvedValue(0),
      tailoringAssessment: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue(storedAssessment()),
      },
      tailoringEvidenceLink: {
        count: vi.fn().mockResolvedValue(0),
        create: vi.fn().mockResolvedValue(storedEvidence()),
      },
      tailoringCode: {
        findFirst: vi.fn().mockResolvedValue({
          countsAsGap: true,
          requiresExternalAcceptance: true,
        }),
      },
      gap: { create: vi.fn().mockResolvedValue({ id: GAP_ID }) },
    };
    const { store, audit } = transactionalStore(transaction);

    await expect(
      store.recordAssessment(
        assessmentWrite({
          applicability: 'APPLICABLE',
          tailoringSchemeId: SCHEME_ID,
          code: 'GAP',
          rationale: 'The requirement is not met in this project.',
          evidence: [
            {
              artifactDocumentRevisionId: ARTIFACT_REVISION_ID,
              summary: 'The frozen verification report shows the current implementation.',
              sourceLabel: 'Verification report',
            },
          ],
        }),
      ),
    ).resolves.toMatchObject({
      kind: 'RECORDED',
      assessment: { id: ASSESSMENT_ID, code: 'GAP' },
    });

    expect(transaction.tailoringEvidenceLink.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        organizationId: ORGANIZATION_ID,
        projectId: PROJECT_ID,
        sourceRequirementId: SOURCE_REQUIREMENT_ID,
        tailoringAssessmentId: ASSESSMENT_ID,
        artifactDocumentRevisionId: ARTIFACT_REVISION_ID,
      }),
    });
    expect(transaction.gap.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        organizationId: ORGANIZATION_ID,
        projectId: PROJECT_ID,
        sourceRequirementId: SOURCE_REQUIREMENT_ID,
        tailoringAssessmentId: ASSESSMENT_ID,
        condition: 'The requirement is not met in this project.',
        requiresExternalAcceptance: true,
        supersedesGapId: null,
      }),
    });
    expect(audit.record.mock.calls.map(([, event]) => event.action)).toEqual([
      'tailoring.evidence.record',
      'tailoring.gaps.opened',
      'tailoring.assessments.record',
    ]);
  });

  it('supersedes only an open predecessor gap and gives its successor the lineage', async () => {
    const transaction = {
      project: { findFirst: vi.fn().mockResolvedValue({ id: PROJECT_ID }) },
      sourceRequirement: { findFirst: vi.fn().mockResolvedValue({ id: SOURCE_REQUIREMENT_ID }) },
      $executeRaw: vi.fn().mockResolvedValue(0),
      tailoringAssessment: {
        findFirst: vi.fn().mockResolvedValue({ id: PREVIOUS_ASSESSMENT_ID }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        create: vi
          .fn()
          .mockResolvedValue(storedAssessment({ supersedesAssessmentId: PREVIOUS_ASSESSMENT_ID })),
      },
      tailoringEvidenceLink: { create: vi.fn() },
      tailoringCode: {
        findFirst: vi.fn().mockResolvedValue({
          countsAsGap: true,
          requiresExternalAcceptance: false,
        }),
      },
      gap: {
        findFirst: vi
          .fn()
          .mockResolvedValue(
            storedGap({ id: PREVIOUS_GAP_ID, tailoringAssessmentId: PREVIOUS_ASSESSMENT_ID }),
          ),
        update: vi.fn().mockResolvedValue(undefined),
        create: vi.fn().mockResolvedValue({ id: GAP_ID }),
      },
    };
    const { store, audit } = transactionalStore(transaction);

    await expect(
      store.recordAssessment(
        assessmentWrite({
          applicability: 'APPLICABLE',
          tailoringSchemeId: SCHEME_ID,
          code: 'GAP',
          rationale: 'The requirement remains unresolved after the revised assessment.',
          supersedesAssessmentId: PREVIOUS_ASSESSMENT_ID,
        }),
      ),
    ).resolves.toMatchObject({ kind: 'RECORDED', assessment: { id: ASSESSMENT_ID } });

    expect(transaction.gap.update).toHaveBeenCalledWith({
      where: { id: PREVIOUS_GAP_ID },
      data: expect.objectContaining({ state: 'SUPERSEDED' }),
    });
    expect(transaction.gap.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ supersedesGapId: PREVIOUS_GAP_ID }),
    });
    expect(audit.record.mock.calls.map(([, event]) => event.action)).toEqual([
      'tailoring.gaps.superseded',
      'tailoring.gaps.opened',
      'tailoring.assessments.record',
    ]);
  });

  it('leaves a closed predecessor gap in history and does not manufacture a successor gap', async () => {
    const transaction = {
      project: { findFirst: vi.fn().mockResolvedValue({ id: PROJECT_ID }) },
      sourceRequirement: { findFirst: vi.fn().mockResolvedValue({ id: SOURCE_REQUIREMENT_ID }) },
      $executeRaw: vi.fn().mockResolvedValue(0),
      tailoringAssessment: {
        findFirst: vi.fn().mockResolvedValue({ id: PREVIOUS_ASSESSMENT_ID }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        create: vi
          .fn()
          .mockResolvedValue(storedAssessment({ supersedesAssessmentId: PREVIOUS_ASSESSMENT_ID })),
      },
      tailoringCode: {
        findFirst: vi.fn().mockResolvedValue({
          countsAsGap: false,
          requiresExternalAcceptance: false,
        }),
      },
      gap: {
        findFirst: vi.fn().mockResolvedValue(
          storedGap({
            id: PREVIOUS_GAP_ID,
            tailoringAssessmentId: PREVIOUS_ASSESSMENT_ID,
            state: 'CLOSED',
          }),
        ),
        update: vi.fn(),
        create: vi.fn(),
      },
    };
    const { store } = transactionalStore(transaction);

    await expect(
      store.recordAssessment(
        assessmentWrite({
          applicability: 'APPLICABLE',
          tailoringSchemeId: SCHEME_ID,
          code: 'GAP',
          rationale: 'The replacement decision is not a gap.',
          supersedesAssessmentId: PREVIOUS_ASSESSMENT_ID,
        }),
      ),
    ).resolves.toMatchObject({ kind: 'RECORDED' });

    expect(transaction.gap.update).not.toHaveBeenCalled();
    expect(transaction.gap.create).not.toHaveBeenCalled();
  });

  it('fails closed if a gap-counting write reaches persistence without its required rationale', async () => {
    const transaction = {
      project: { findFirst: vi.fn().mockResolvedValue({ id: PROJECT_ID }) },
      sourceRequirement: { findFirst: vi.fn().mockResolvedValue({ id: SOURCE_REQUIREMENT_ID }) },
      $executeRaw: vi.fn().mockResolvedValue(0),
      tailoringAssessment: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue(storedAssessment({ rationale: null })),
      },
      tailoringCode: {
        findFirst: vi.fn().mockResolvedValue({
          countsAsGap: true,
          requiresExternalAcceptance: false,
        }),
      },
      gap: { create: vi.fn() },
    };
    const { store } = transactionalStore(transaction);

    await expect(
      store.recordAssessment(
        assessmentWrite({
          applicability: 'APPLICABLE',
          tailoringSchemeId: SCHEME_ID,
          code: 'GAP',
          rationale: null,
        }),
      ),
    ).rejects.toThrow('gap-counting assessment reached persistence without a rationale');
    expect(transaction.gap.create).not.toHaveBeenCalled();
  });
});

describe('PrismaTailoringStore scheme administration', () => {
  it('does not disclose code semantics when either the project or scheme is outside the tenant', async () => {
    const prisma = {
      project: { findFirst: vi.fn().mockResolvedValue(null) },
      tailoringScheme: { findFirst: vi.fn().mockResolvedValue({ id: SCHEME_ID }) },
      tailoringCode: { findFirst: vi.fn() },
    };

    await expect(
      storeWith(prisma).findTailoringCode(
        ORGANIZATION_ID.toUpperCase(),
        PROJECT_ID.toUpperCase(),
        SCHEME_ID.toUpperCase(),
        'GAP',
      ),
    ).resolves.toBeNull();
    expect(prisma.tailoringCode.findFirst).not.toHaveBeenCalled();
  });

  it('returns all immutable code semantics from a project-owned scheme', async () => {
    const prisma = {
      project: { findFirst: vi.fn().mockResolvedValue({ id: PROJECT_ID }) },
      tailoringScheme: { findFirst: vi.fn().mockResolvedValue({ id: SCHEME_ID }) },
      tailoringCode: { findFirst: vi.fn().mockResolvedValue(storedCode()) },
    };

    await expect(
      storeWith(prisma).findTailoringCode(ORGANIZATION_ID, PROJECT_ID, SCHEME_ID, 'GAP'),
    ).resolves.toEqual({
      id: 'GAP',
      label: 'Gap requiring closure',
      definition: 'The project has not met this requirement.',
      requiresRationale: true,
      requiresEvidence: true,
      countsAsGap: true,
      requiresExternalAcceptance: true,
      isTerminal: false,
    });
  });

  it('returns null when an owned scheme does not define the requested code', async () => {
    const prisma = {
      project: { findFirst: vi.fn().mockResolvedValue({ id: PROJECT_ID }) },
      tailoringScheme: { findFirst: vi.fn().mockResolvedValue({ id: SCHEME_ID }) },
      tailoringCode: { findFirst: vi.fn().mockResolvedValue(null) },
    };

    await expect(
      storeWith(prisma).findTailoringCode(ORGANIZATION_ID, PROJECT_ID, SCHEME_ID, 'MISSING'),
    ).resolves.toBeNull();
  });

  it('returns no administration data for a missing project without querying codes', async () => {
    const prisma = {
      project: { findFirst: vi.fn().mockResolvedValue(null) },
      tailoringScheme: { findMany: vi.fn() },
      tailoringCode: { findMany: vi.fn() },
    };

    await expect(
      storeWith(prisma).listTailoringSchemes(ORGANIZATION_ID, PROJECT_ID),
    ).resolves.toEqual([]);
    expect(prisma.tailoringScheme.findMany).not.toHaveBeenCalled();
    expect(prisma.tailoringCode.findMany).not.toHaveBeenCalled();
  });

  it('handles a project with no schemes without issuing an empty code query', async () => {
    const prisma = {
      project: { findFirst: vi.fn().mockResolvedValue({ id: PROJECT_ID }) },
      tailoringScheme: { findMany: vi.fn().mockResolvedValue([]) },
      tailoringCode: { findMany: vi.fn() },
    };

    await expect(
      storeWith(prisma).listTailoringSchemes(ORGANIZATION_ID, PROJECT_ID),
    ).resolves.toEqual([]);
    expect(prisma.tailoringCode.findMany).not.toHaveBeenCalled();
  });

  it('groups immutable code definitions under each scheme in administration order', async () => {
    const historicScheme = storedScheme({
      id: PREVIOUS_SCHEME_ID,
      name: 'Historic scheme',
      isActive: false,
    });
    const prisma = {
      project: { findFirst: vi.fn().mockResolvedValue({ id: PROJECT_ID }) },
      tailoringScheme: { findMany: vi.fn().mockResolvedValue([historicScheme, storedScheme()]) },
      tailoringCode: {
        findMany: vi.fn().mockResolvedValue([
          storedCode({
            tailoringSchemeId: PREVIOUS_SCHEME_ID,
            codeId: 'ARCHIVE',
            label: 'Historic code',
            requiresEvidence: false,
            countsAsGap: false,
            requiresExternalAcceptance: false,
            isTerminal: true,
          }),
          storedCode(),
        ]),
      },
    };

    await expect(
      storeWith(prisma).listTailoringSchemes(ORGANIZATION_ID, PROJECT_ID),
    ).resolves.toEqual([
      expect.objectContaining({
        id: PREVIOUS_SCHEME_ID,
        name: 'Historic scheme',
        isActive: false,
        codes: [expect.objectContaining({ id: 'ARCHIVE', isTerminal: true })],
      }),
      expect.objectContaining({
        id: SCHEME_ID,
        isActive: true,
        codes: [
          expect.objectContaining({
            id: 'GAP',
            requiresEvidence: true,
            countsAsGap: true,
            requiresExternalAcceptance: true,
          }),
        ],
      }),
    ]);
  });

  it('retains schemes that intentionally have no code definitions in the grouped result', async () => {
    const emptyScheme = storedScheme({ id: PREVIOUS_SCHEME_ID, isActive: false });
    const prisma = {
      project: { findFirst: vi.fn().mockResolvedValue({ id: PROJECT_ID }) },
      tailoringScheme: { findMany: vi.fn().mockResolvedValue([emptyScheme]) },
      tailoringCode: { findMany: vi.fn().mockResolvedValue([]) },
    };

    await expect(
      storeWith(prisma).listTailoringSchemes(ORGANIZATION_ID, PROJECT_ID),
    ).resolves.toEqual([expect.objectContaining({ id: PREVIOUS_SCHEME_ID, codes: [] })]);
  });

  it('does not create a scheme when the project is not owned by the organization', async () => {
    const transaction = {
      project: { findFirst: vi.fn().mockResolvedValue(null) },
      $executeRaw: vi.fn(),
      tailoringScheme: { findFirst: vi.fn(), create: vi.fn() },
      tailoringCode: { createMany: vi.fn() },
    };
    const { store, audit } = transactionalStore(transaction);

    await expect(store.createTailoringScheme(schemeWrite())).resolves.toBeNull();
    expect(transaction.$executeRaw).not.toHaveBeenCalled();
    expect(transaction.tailoringScheme.create).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('deactivates the predecessor, creates immutable codes, and audits an activated scheme', async () => {
    const transaction = {
      project: { findFirst: vi.fn().mockResolvedValue({ id: PROJECT_ID }) },
      $executeRaw: vi.fn().mockResolvedValue(0),
      tailoringScheme: {
        findFirst: vi.fn().mockResolvedValue({ id: PREVIOUS_SCHEME_ID }),
        update: vi.fn().mockResolvedValue(undefined),
        create: vi.fn().mockResolvedValue(storedScheme()),
      },
      tailoringCode: { createMany: vi.fn().mockResolvedValue({ count: 1 }) },
    };
    const { store, audit } = transactionalStore(transaction);

    await expect(store.createTailoringScheme(schemeWrite())).resolves.toMatchObject({
      id: SCHEME_ID,
      isActive: true,
      codes: [expect.objectContaining({ id: 'GAP', countsAsGap: true })],
    });

    expect(transaction.tailoringScheme.update).toHaveBeenCalledWith({
      where: { id: PREVIOUS_SCHEME_ID },
      data: { isActive: false },
    });
    expect(transaction.tailoringCode.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          organizationId: ORGANIZATION_ID,
          tailoringSchemeId: SCHEME_ID,
          codeId: 'GAP',
          requiresRationale: true,
          requiresEvidence: true,
          countsAsGap: true,
          requiresExternalAcceptance: true,
          isTerminal: false,
        }),
      ],
    });
    expect(audit.record.mock.calls.map(([, event]) => event.action)).toEqual([
      'tailoring.schemes.created',
      'tailoring.schemes.activated',
    ]);
  });

  it('can create an inactive successor without touching the active scheme', async () => {
    const request = schemeWrite();
    request.request = { ...request.request, activate: false };
    const transaction = {
      project: { findFirst: vi.fn().mockResolvedValue({ id: PROJECT_ID }) },
      $executeRaw: vi.fn().mockResolvedValue(0),
      tailoringScheme: {
        findFirst: vi.fn(),
        update: vi.fn(),
        create: vi.fn().mockResolvedValue(storedScheme({ isActive: false })),
      },
      tailoringCode: { createMany: vi.fn().mockResolvedValue({ count: 1 }) },
    };
    const { store, audit } = transactionalStore(transaction);

    await expect(store.createTailoringScheme(request)).resolves.toMatchObject({ isActive: false });
    expect(transaction.tailoringScheme.findFirst).not.toHaveBeenCalled();
    expect(transaction.tailoringScheme.update).not.toHaveBeenCalled();
    expect(audit.record.mock.calls.map(([, event]) => event.action)).toEqual([
      'tailoring.schemes.created',
    ]);
  });

  it('creates an active first scheme when no prior activation exists', async () => {
    const transaction = {
      project: { findFirst: vi.fn().mockResolvedValue({ id: PROJECT_ID }) },
      $executeRaw: vi.fn().mockResolvedValue(0),
      tailoringScheme: {
        findFirst: vi.fn().mockResolvedValue(null),
        update: vi.fn(),
        create: vi.fn().mockResolvedValue(storedScheme()),
      },
      tailoringCode: { createMany: vi.fn().mockResolvedValue({ count: 1 }) },
    };
    const { store, audit } = transactionalStore(transaction);

    await expect(store.createTailoringScheme(schemeWrite())).resolves.toMatchObject({
      isActive: true,
    });
    expect(transaction.tailoringScheme.update).not.toHaveBeenCalled();
    expect(audit.record.mock.calls[1]?.[1]).toMatchObject({
      details: { previousActiveTailoringSchemeId: null },
    });
  });

  it('reports a missing project or scheme when activation cannot be authorized', async () => {
    const noProject = transactionalStore({
      project: { findFirst: vi.fn().mockResolvedValue(null) },
      $executeRaw: vi.fn(),
      tailoringScheme: { findFirst: vi.fn() },
    });
    await expect(noProject.store.activateTailoringScheme(activationWrite())).resolves.toEqual({
      kind: 'NOT_FOUND',
    });

    const noScheme = transactionalStore({
      project: { findFirst: vi.fn().mockResolvedValue({ id: PROJECT_ID }) },
      $executeRaw: vi.fn().mockResolvedValue(0),
      tailoringScheme: { findFirst: vi.fn().mockResolvedValue(null) },
    });
    await expect(noScheme.store.activateTailoringScheme(activationWrite())).resolves.toEqual({
      kind: 'NOT_FOUND',
    });
  });

  it('returns an already active scheme without needless state writes', async () => {
    const transaction = {
      project: { findFirst: vi.fn().mockResolvedValue({ id: PROJECT_ID }) },
      $executeRaw: vi.fn().mockResolvedValue(0),
      tailoringScheme: {
        findFirst: vi.fn().mockResolvedValue(storedScheme()),
        update: vi.fn(),
      },
      tailoringCode: { findMany: vi.fn().mockResolvedValue([storedCode()]) },
    };
    const { store, audit } = transactionalStore(transaction);

    await expect(store.activateTailoringScheme(activationWrite())).resolves.toMatchObject({
      kind: 'ACTIVATED',
      scheme: { id: SCHEME_ID, isActive: true, codes: [expect.objectContaining({ id: 'GAP' })] },
    });
    expect(transaction.tailoringScheme.update).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('switches activation atomically and retains the new scheme code definitions', async () => {
    const inactiveScheme = storedScheme({ isActive: false });
    const transaction = {
      project: { findFirst: vi.fn().mockResolvedValue({ id: PROJECT_ID }) },
      $executeRaw: vi.fn().mockResolvedValue(0),
      tailoringScheme: {
        findFirst: vi
          .fn()
          .mockResolvedValueOnce(inactiveScheme)
          .mockResolvedValueOnce({ id: PREVIOUS_SCHEME_ID }),
        update: vi.fn().mockResolvedValue(storedScheme({ isActive: true })),
      },
      tailoringCode: { findMany: vi.fn().mockResolvedValue([storedCode()]) },
    };
    const { store, audit } = transactionalStore(transaction);

    await expect(store.activateTailoringScheme(activationWrite())).resolves.toMatchObject({
      kind: 'ACTIVATED',
      scheme: { id: SCHEME_ID, isActive: true },
    });
    expect(transaction.tailoringScheme.update).toHaveBeenNthCalledWith(1, {
      where: { id: PREVIOUS_SCHEME_ID },
      data: { isActive: false },
    });
    expect(transaction.tailoringScheme.update).toHaveBeenNthCalledWith(2, {
      where: { id: SCHEME_ID },
      data: { isActive: true },
    });
    expect(audit.record.mock.calls.map(([, event]) => event.action)).toEqual([
      'tailoring.schemes.activated',
    ]);
  });

  it('activates an inactive scheme with no predecessor without an unnecessary deactivation', async () => {
    const transaction = {
      project: { findFirst: vi.fn().mockResolvedValue({ id: PROJECT_ID }) },
      $executeRaw: vi.fn().mockResolvedValue(0),
      tailoringScheme: {
        findFirst: vi
          .fn()
          .mockResolvedValueOnce(storedScheme({ isActive: false }))
          .mockResolvedValueOnce(null),
        update: vi.fn().mockResolvedValue(storedScheme({ isActive: true })),
      },
      tailoringCode: { findMany: vi.fn().mockResolvedValue([storedCode()]) },
    };
    const { store, audit } = transactionalStore(transaction);

    await expect(store.activateTailoringScheme(activationWrite())).resolves.toMatchObject({
      kind: 'ACTIVATED',
      scheme: { isActive: true },
    });
    expect(transaction.tailoringScheme.update).toHaveBeenCalledTimes(1);
    expect(audit.record.mock.calls[0]?.[1]).toMatchObject({
      details: { previousActiveTailoringSchemeId: null },
    });
  });
});

describe('PrismaTailoringStore scope and evidence links', () => {
  it('records a project-wide scope claim without pretending it is requirement-specific', async () => {
    const claim = {
      id: '0190f000-0000-7000-8000-0000000000d2',
      projectId: PROJECT_ID,
      sourceRequirementId: null,
      statement: 'The product is deployed in an isolated test environment.',
      sourceLabel: 'Project plan',
    };
    const transaction = {
      project: { findFirst: vi.fn().mockResolvedValue({ id: PROJECT_ID }) },
      sourceRequirement: { findFirst: vi.fn() },
      projectScopeClaim: { create: vi.fn().mockResolvedValue(claim) },
    };
    const { store, audit } = transactionalStore(transaction);

    await expect(store.recordProjectScopeClaim(scopeClaimWrite())).resolves.toEqual(claim);
    expect(transaction.sourceRequirement.findFirst).not.toHaveBeenCalled();
    expect(audit.record.mock.calls.map(([, event]) => event.action)).toEqual([
      'tailoring.scope_claims.recorded',
    ]);
  });

  it('does not create a scope claim when its project or named requirement is absent', async () => {
    const request = scopeClaimWrite();
    request.request = { ...request.request, sourceRequirementId: SOURCE_REQUIREMENT_ID };
    const transaction = {
      project: { findFirst: vi.fn().mockResolvedValue({ id: PROJECT_ID }) },
      sourceRequirement: { findFirst: vi.fn().mockResolvedValue(null) },
      projectScopeClaim: { create: vi.fn() },
    };
    const { store, audit } = transactionalStore(transaction);

    await expect(store.recordProjectScopeClaim(request)).resolves.toBeNull();
    expect(transaction.projectScopeClaim.create).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('lists only release-provenance artifact identities suitable for evidence selection', async () => {
    const prisma = {
      documentRevision: { findMany: vi.fn().mockResolvedValue([storedArtifact()]) },
    };

    await expect(storeWith(prisma).listEvidenceArtifacts(ORGANIZATION_ID)).resolves.toEqual([
      {
        id: ARTIFACT_REVISION_ID,
        documentNumber: 'VR-001',
        documentTitle: 'Verification report',
        revisionLabel: 'R1',
        contentHashAlgorithm: 'SHA-256',
        contentHashDigest: 'b'.repeat(64),
      },
    ]);
    expect(prisma.documentRevision.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          organizationId: ORGANIZATION_ID,
          OR: [
            { state: { in: ['RELEASED', 'OBSOLETE'] } },
            { state: 'ARCHIVED', releasedAt: { not: null } },
          ],
        },
      }),
    );
  });

  it('requires both an owned assessment and frozen artifact before recording evidence', async () => {
    const transaction = {
      tailoringAssessment: { findFirst: vi.fn().mockResolvedValue(null) },
      documentRevision: { findFirst: vi.fn().mockResolvedValue({ id: ARTIFACT_REVISION_ID }) },
      tailoringEvidenceLink: { create: vi.fn() },
    };
    const { store, audit } = transactionalStore(transaction);

    await expect(store.recordEvidence(evidenceWrite())).resolves.toEqual({ kind: 'NOT_FOUND' });
    expect(transaction.tailoringEvidenceLink.create).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('records an evidence link against the exact assessment and frozen artifact', async () => {
    const transaction = {
      tailoringAssessment: {
        findFirst: vi.fn().mockResolvedValue({
          id: ASSESSMENT_ID,
          projectId: PROJECT_ID,
          sourceRequirementId: SOURCE_REQUIREMENT_ID,
        }),
      },
      documentRevision: { findFirst: vi.fn().mockResolvedValue({ id: ARTIFACT_REVISION_ID }) },
      tailoringEvidenceLink: {
        count: vi.fn().mockResolvedValue(0),
        create: vi.fn().mockResolvedValue(storedEvidence()),
      },
    };
    const { store, audit } = transactionalStore(transaction);

    await expect(store.recordEvidence(evidenceWrite())).resolves.toMatchObject({
      kind: 'RECORDED',
      evidence: {
        id: EVIDENCE_ID,
        tailoringAssessmentId: ASSESSMENT_ID,
        artifactDocumentRevisionId: ARTIFACT_REVISION_ID,
      },
    });
    expect(transaction.tailoringEvidenceLink.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        tailoringAssessmentId: ASSESSMENT_ID,
        artifactDocumentRevisionId: ARTIFACT_REVISION_ID,
      }),
    });
    expect(transaction.documentRevision.findFirst).toHaveBeenCalledWith({
      where: {
        id: ARTIFACT_REVISION_ID,
        organizationId: ORGANIZATION_ID,
        OR: [
          { state: { in: ['RELEASED', 'OBSOLETE'] } },
          { state: 'ARCHIVED', releasedAt: { not: null } },
        ],
      },
      select: { id: true },
    });
    expect(audit.record.mock.calls.map(([, event]) => event.action)).toEqual([
      'tailoring.evidence.recorded',
    ]);
  });

  it('maps the final frozen-artifact trigger rejection to a typed assessment outcome', async () => {
    const prisma = {
      $transaction: vi
        .fn()
        .mockRejectedValue(
          new Error(
            'Tailoring evidence must cite a frozen document revision with release provenance',
          ),
        ),
    };

    await expect(storeWith(prisma).recordAssessment(assessmentWrite())).resolves.toEqual({
      kind: 'EVIDENCE_UNAVAILABLE',
    });
  });
});

describe('PrismaTailoringStore gap lifecycle', () => {
  it('returns no gaps and does not query links when the project is outside the tenant', async () => {
    const prisma = {
      project: { findFirst: vi.fn().mockResolvedValue(null) },
      gap: { findMany: vi.fn() },
      gapWorkItem: { findMany: vi.fn() },
    };

    await expect(storeWith(prisma).listGaps(ORGANIZATION_ID, PROJECT_ID)).resolves.toEqual([]);
    expect(prisma.gap.findMany).not.toHaveBeenCalled();
    expect(prisma.gapWorkItem.findMany).not.toHaveBeenCalled();
  });

  it('groups typed closure-action links under their durable gap', async () => {
    const secondGapId = '0190f000-0000-7000-8000-0000000000e4';
    const prisma = {
      project: { findFirst: vi.fn().mockResolvedValue({ id: PROJECT_ID }) },
      gap: {
        findMany: vi.fn().mockResolvedValue([
          storedGap(),
          storedGap({
            id: secondGapId,
            tailoringAssessmentId: PREVIOUS_ASSESSMENT_ID,
            state: 'SUPERSEDED',
            supersededAt: FIXED_DATE,
          }),
        ]),
      },
      gapWorkItem: { findMany: vi.fn().mockResolvedValue([storedGapWorkItem()]) },
    };

    await expect(storeWith(prisma).listGaps(ORGANIZATION_ID, PROJECT_ID)).resolves.toEqual([
      expect.objectContaining({
        id: GAP_ID,
        state: 'OPEN',
        closureActions: [
          {
            id: GAP_WORK_ITEM_LINK_ID,
            gapId: GAP_ID,
            workItemId: WORK_ITEM_ID,
            linkType: 'CLOSURE_ACTION',
            createdAt: FIXED_DATE.toISOString(),
          },
        ],
      }),
      expect.objectContaining({ id: secondGapId, state: 'SUPERSEDED', closureActions: [] }),
    ]);
  });

  it('handles a project with no gaps without issuing an empty closure-link query', async () => {
    const prisma = {
      project: { findFirst: vi.fn().mockResolvedValue({ id: PROJECT_ID }) },
      gap: { findMany: vi.fn().mockResolvedValue([]) },
      gapWorkItem: { findMany: vi.fn() },
    };

    await expect(storeWith(prisma).listGaps(ORGANIZATION_ID, PROJECT_ID)).resolves.toEqual([]);
    expect(prisma.gapWorkItem.findMany).not.toHaveBeenCalled();
  });

  it('does not link a work item when either the gap or work item is unavailable in the project', async () => {
    const transaction = {
      gap: { findFirst: vi.fn().mockResolvedValue(null) },
      workItem: { findFirst: vi.fn().mockResolvedValue({ id: WORK_ITEM_ID }) },
      gapWorkItem: { findFirst: vi.fn(), create: vi.fn() },
    };
    const { store, audit } = transactionalStore(transaction);

    await expect(store.linkGapWorkItem(gapWorkItemWrite())).resolves.toEqual({ kind: 'NOT_FOUND' });
    expect(transaction.gapWorkItem.findFirst).not.toHaveBeenCalled();
    expect(transaction.gapWorkItem.create).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('refuses closure-action links once a gap is no longer open', async () => {
    const transaction = {
      gap: { findFirst: vi.fn().mockResolvedValue({ id: GAP_ID, state: 'CLOSED' }) },
      workItem: { findFirst: vi.fn().mockResolvedValue({ id: WORK_ITEM_ID, state: 'DRAFT' }) },
      gapWorkItem: { findFirst: vi.fn(), create: vi.fn() },
    };

    await expect(
      transactionalStore(transaction).store.linkGapWorkItem(gapWorkItemWrite()),
    ).resolves.toEqual({ kind: 'NOT_LINKABLE', reason: 'GAP_NOT_OPEN' });
    expect(transaction.gapWorkItem.findFirst).not.toHaveBeenCalled();
  });

  it('refuses a cancelled work item as an immutable closure action', async () => {
    const transaction = {
      gap: { findFirst: vi.fn().mockResolvedValue({ id: GAP_ID, state: 'OPEN' }) },
      workItem: { findFirst: vi.fn().mockResolvedValue({ id: WORK_ITEM_ID, state: 'CANCELLED' }) },
      gapWorkItem: { findFirst: vi.fn(), create: vi.fn() },
    };
    const { store, audit } = transactionalStore(transaction);

    await expect(store.linkGapWorkItem(gapWorkItemWrite())).resolves.toEqual({
      kind: 'NOT_LINKABLE',
      reason: 'WORK_ITEM_CANCELLED',
    });
    expect(transaction.gapWorkItem.findFirst).not.toHaveBeenCalled();
    expect(transaction.gapWorkItem.create).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('maps a cancellation/link race rejected by the final database trigger', async () => {
    const prisma = {
      $transaction: vi
        .fn()
        .mockRejectedValue(new Error('A cancelled work item cannot be linked as a closure action')),
    };

    await expect(storeWith(prisma).linkGapWorkItem(gapWorkItemWrite())).resolves.toEqual({
      kind: 'NOT_LINKABLE',
      reason: 'WORK_ITEM_CANCELLED',
    });

    const unexpected = new Error('database connection was lost');
    await expect(
      storeWith({ $transaction: vi.fn().mockRejectedValue(unexpected) }).linkGapWorkItem(
        gapWorkItemWrite(),
      ),
    ).rejects.toBe(unexpected);
  });

  it('returns an existing typed link without duplicating it', async () => {
    const transaction = {
      gap: { findFirst: vi.fn().mockResolvedValue({ id: GAP_ID, state: 'OPEN' }) },
      workItem: { findFirst: vi.fn().mockResolvedValue({ id: WORK_ITEM_ID, state: 'DRAFT' }) },
      gapWorkItem: {
        findFirst: vi.fn().mockResolvedValue(storedGapWorkItem()),
        create: vi.fn(),
      },
    };
    const { store, audit } = transactionalStore(transaction);

    await expect(store.linkGapWorkItem(gapWorkItemWrite())).resolves.toEqual({
      kind: 'LINKED',
      link: {
        id: GAP_WORK_ITEM_LINK_ID,
        gapId: GAP_ID,
        workItemId: WORK_ITEM_ID,
        linkType: 'CLOSURE_ACTION',
        createdAt: FIXED_DATE.toISOString(),
      },
    });
    expect(transaction.gapWorkItem.create).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('creates and audits a new typed closure-action link in the gap project', async () => {
    const transaction = {
      gap: { findFirst: vi.fn().mockResolvedValue({ id: GAP_ID, state: 'OPEN' }) },
      workItem: { findFirst: vi.fn().mockResolvedValue({ id: WORK_ITEM_ID, state: 'DRAFT' }) },
      gapWorkItem: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue(storedGapWorkItem()),
      },
    };
    const { store, audit } = transactionalStore(transaction);

    await expect(store.linkGapWorkItem(gapWorkItemWrite())).resolves.toMatchObject({
      kind: 'LINKED',
      link: { id: GAP_WORK_ITEM_LINK_ID, linkType: 'CLOSURE_ACTION' },
    });
    expect(transaction.gapWorkItem.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        organizationId: ORGANIZATION_ID,
        projectId: PROJECT_ID,
        gapId: GAP_ID,
        workItemId: WORK_ITEM_ID,
        linkType: 'CLOSURE_ACTION',
      }),
    });
    expect(audit.record.mock.calls.map(([, event]) => event.action)).toEqual([
      'tailoring.gaps.closure_action_linked',
    ]);
  });

  it('does not close an absent gap', async () => {
    const transaction = {
      gap: { findFirst: vi.fn().mockResolvedValue(null), update: vi.fn() },
      gapWorkItem: { findMany: vi.fn() },
      workItem: { findMany: vi.fn() },
    };

    await expect(transactionalStore(transaction).store.closeGap(gapCloseWrite())).resolves.toEqual({
      kind: 'NOT_FOUND',
    });
    expect(transaction.gapWorkItem.findMany).not.toHaveBeenCalled();
  });

  it('refuses closure for non-open gaps or missing mandatory external acceptance', async () => {
    const noLongerOpen = transactionalStore({
      gap: {
        findFirst: vi.fn().mockResolvedValue(storedGap({ state: 'SUPERSEDED' })),
        update: vi.fn(),
      },
      gapWorkItem: { findMany: vi.fn() },
      workItem: { findMany: vi.fn() },
    });
    await expect(noLongerOpen.store.closeGap(gapCloseWrite())).resolves.toEqual({
      kind: 'NOT_CLOSABLE',
    });

    const missingExternal = transactionalStore({
      gap: { findFirst: vi.fn().mockResolvedValue(storedGap()), update: vi.fn() },
      gapWorkItem: { findMany: vi.fn() },
      workItem: { findMany: vi.fn() },
    });
    const request = gapCloseWrite();
    request.request = {
      ...request.request,
      externalAcceptanceReference: null,
      externalAcceptedAt: null,
    };
    await expect(missingExternal.store.closeGap(request)).resolves.toEqual({
      kind: 'NOT_CLOSABLE',
    });
    expect(missingExternal.store).toBeDefined();
  });

  it('refuses closure without links or while any typed action remains open', async () => {
    const noLinks = transactionalStore({
      gap: {
        findFirst: vi.fn().mockResolvedValue(storedGap({ requiresExternalAcceptance: false })),
        update: vi.fn(),
      },
      gapWorkItem: { findMany: vi.fn().mockResolvedValue([]) },
      workItem: { findMany: vi.fn() },
    });
    const withoutExternal = gapCloseWrite();
    withoutExternal.request = {
      ...withoutExternal.request,
      externalAcceptanceReference: null,
      externalAcceptedAt: null,
    };
    await expect(noLinks.store.closeGap(withoutExternal)).resolves.toEqual({
      kind: 'NOT_CLOSABLE',
    });

    const openAction = transactionalStore({
      gap: {
        findFirst: vi.fn().mockResolvedValue(storedGap({ requiresExternalAcceptance: false })),
        update: vi.fn(),
      },
      gapWorkItem: { findMany: vi.fn().mockResolvedValue([storedGapWorkItem()]) },
      workItem: { findMany: vi.fn().mockResolvedValue([{ id: WORK_ITEM_ID, state: 'OPEN' }]) },
    });
    await expect(openAction.store.closeGap(withoutExternal)).resolves.toEqual({
      kind: 'NOT_CLOSABLE',
    });
  });

  it('closes an open gap only after its typed action is closed and records closure evidence', async () => {
    const closedGap = storedGap({
      state: 'CLOSED',
      closedAt: FIXED_DATE,
      closedByPersonId: PERSON_ID,
      closureRationale: 'The linked verification action is complete.',
      externalAcceptanceReference: 'ACCEPT-42',
      externalAcceptedAt: FIXED_DATE,
    });
    const transaction = {
      gap: {
        findFirst: vi.fn().mockResolvedValue(storedGap()),
        update: vi.fn().mockResolvedValue(closedGap),
      },
      gapWorkItem: { findMany: vi.fn().mockResolvedValue([storedGapWorkItem()]) },
      workItem: { findMany: vi.fn().mockResolvedValue([{ id: WORK_ITEM_ID, state: 'CLOSED' }]) },
    };
    const { store, audit } = transactionalStore(transaction);

    await expect(store.closeGap(gapCloseWrite())).resolves.toEqual({
      kind: 'CLOSED',
      gap: expect.objectContaining({
        id: GAP_ID,
        state: 'CLOSED',
        closureRationale: 'The linked verification action is complete.',
        closureActions: [expect.objectContaining({ workItemId: WORK_ITEM_ID })],
      }),
    });
    expect(transaction.gap.update).toHaveBeenCalledWith({
      where: { id: GAP_ID },
      data: expect.objectContaining({
        state: 'CLOSED',
        closedByPersonId: PERSON_ID,
        closureRationale: 'The linked verification action is complete.',
        externalAcceptanceReference: 'ACCEPT-42',
      }),
    });
    expect(audit.record.mock.calls.map(([, event]) => event.action)).toEqual([
      'tailoring.gaps.closed',
    ]);
  });

  it('closes a non-external gap without inventing an external acceptance timestamp', async () => {
    const closedGap = storedGap({
      requiresExternalAcceptance: false,
      state: 'CLOSED',
      closedAt: FIXED_DATE,
      closedByPersonId: PERSON_ID,
      closureRationale: 'The linked verification action is complete.',
    });
    const transaction = {
      gap: {
        findFirst: vi.fn().mockResolvedValue(storedGap({ requiresExternalAcceptance: false })),
        update: vi.fn().mockResolvedValue(closedGap),
      },
      gapWorkItem: { findMany: vi.fn().mockResolvedValue([storedGapWorkItem()]) },
      workItem: { findMany: vi.fn().mockResolvedValue([{ id: WORK_ITEM_ID, state: 'CLOSED' }]) },
    };
    const request = gapCloseWrite();
    request.request = {
      ...request.request,
      externalAcceptanceReference: null,
      externalAcceptedAt: null,
    };

    await expect(transactionalStore(transaction).store.closeGap(request)).resolves.toMatchObject({
      kind: 'CLOSED',
      gap: { state: 'CLOSED', externalAcceptedAt: null },
    });
    expect(transaction.gap.update).toHaveBeenCalledWith({
      where: { id: GAP_ID },
      data: expect.objectContaining({ externalAcceptedAt: null }),
    });
  });
});

describe('PrismaTailoringStore T4 frozen-history boundaries', () => {
  it('returns not found when freeze preconditions or the materialized snapshot are absent', async () => {
    const missingPreflight = storeWith({
      project: { findFirst: vi.fn().mockResolvedValue(null) },
      requirementSet: { findFirst: vi.fn().mockResolvedValue({ id: REQUIREMENT_SET_ID }) },
    });
    await expect(
      missingPreflight.freezeMatrixRevision(matrixRevisionFreezeWrite()),
    ).resolves.toEqual({
      kind: 'NOT_FOUND',
    });

    const noMaterialization = storeWith({
      project: { findFirst: vi.fn().mockResolvedValue({ id: PROJECT_ID }) },
      requirementSet: { findFirst: vi.fn().mockResolvedValue({ id: REQUIREMENT_SET_ID }) },
      $transaction: vi.fn(async (callback: (transaction: object) => unknown) =>
        callback({
          $executeRaw: vi.fn().mockResolvedValue(0),
          $queryRaw: vi.fn().mockResolvedValue([]),
        }),
      ),
    });
    await expect(
      noMaterialization.freezeMatrixRevision(matrixRevisionFreezeWrite()),
    ).resolves.toEqual({
      kind: 'NOT_FOUND',
    });
  });

  it('coalesces an identical frozen snapshot instead of persisting duplicate immutable data', async () => {
    const existing = storedMatrixRevision();
    const csv = storedMatrixRevisionArtifact();
    const xlsx = storedMatrixRevisionArtifact({
      id: '0190f000-0000-7000-8000-000000000098',
      format: 'XLSX',
    });
    const docx = storedMatrixRevisionArtifact({
      id: '0190f000-0000-7000-8000-000000000099',
      format: 'DOCX',
    });
    const transaction = {
      $executeRaw: vi.fn().mockResolvedValue(0),
      $queryRaw: vi.fn().mockResolvedValue([
        {
          capturedAt: FIXED_DATE,
          sourceDocumentRevisionId: DOCUMENT_REVISION_ID,
          snapshot: existing.snapshot,
          snapshotSha256: existing.snapshotSha256,
        },
      ]),
      matrixRevision: {
        findFirst: vi.fn().mockResolvedValue(existing),
        create: vi.fn(),
      },
      matrixRevisionArtifact: {
        findMany: vi.fn().mockResolvedValue([csv, xlsx, docx]),
        createMany: vi.fn(),
      },
    };
    const prisma = {
      project: { findFirst: vi.fn().mockResolvedValue({ id: PROJECT_ID }) },
      requirementSet: { findFirst: vi.fn().mockResolvedValue({ id: REQUIREMENT_SET_ID }) },
      $transaction: vi.fn(async (callback: (value: typeof transaction) => unknown) =>
        callback(transaction),
      ),
    };
    const audit = auditRecorder();

    await expect(
      storeWith(prisma, audit).freezeMatrixRevision(matrixRevisionFreezeWrite()),
    ).resolves.toMatchObject({
      kind: 'FROZEN',
      revision: {
        id: MATRIX_REVISION_ID,
        artifacts: [{ format: 'CSV' }, { format: 'XLSX' }, { format: 'DOCX' }],
      },
    });
    expect(transaction.$executeRaw).toHaveBeenCalledOnce();
    expect(transaction.matrixRevision.create).not.toHaveBeenCalled();
    expect(transaction.matrixRevisionArtifact.createMany).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('lists exact current artifacts while keeping readable pre-artifact history', async () => {
    const current = storedMatrixRevision();
    const legacy = storedMatrixRevision({
      id: SECOND_SOURCE_REQUIREMENT_ID,
      capturedAt: new Date('2026-08-03T17:01:00.000Z'),
    });
    const csv = storedMatrixRevisionArtifact();
    const xlsx = storedMatrixRevisionArtifact({
      id: '0190f000-0000-7000-8000-000000000098',
      format: 'XLSX',
    });
    const docx = storedMatrixRevisionArtifact({
      id: '0190f000-0000-7000-8000-000000000099',
      format: 'DOCX',
    });
    const prisma = {
      matrixRevision: {
        findMany: vi.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([current, legacy]),
      },
      matrixRevisionArtifact: { findMany: vi.fn().mockResolvedValue([csv, xlsx, docx]) },
    };
    const store = storeWith(prisma);
    const query = { projectId: PROJECT_ID, requirementSetId: REQUIREMENT_SET_ID };

    await expect(store.listMatrixRevisions(ORGANIZATION_ID, query)).resolves.toEqual([]);
    await expect(store.listMatrixRevisions(ORGANIZATION_ID, query)).resolves.toMatchObject([
      {
        id: MATRIX_REVISION_ID,
        artifacts: [{ format: 'CSV' }, { format: 'XLSX' }, { format: 'DOCX' }],
      },
      { id: SECOND_SOURCE_REQUIREMENT_ID, artifacts: [] },
    ]);
    expect(prisma.matrixRevisionArtifact.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.matrixRevision.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ take: 100 }),
    );
  });

  it('keeps missing frozen reports and exports absent', async () => {
    const prisma = {
      matrixRevision: { findFirst: vi.fn().mockResolvedValue(null) },
      matrixRevisionArtifact: { findFirst: vi.fn().mockResolvedValue(null) },
    };
    const store = storeWith(prisma);

    await expect(store.findMatrixRevision(ORGANIZATION_ID, MATRIX_REVISION_ID)).resolves.toBeNull();
    await expect(
      store.findMatrixRevisionArtifact(ORGANIZATION_ID, MATRIX_REVISION_ID, 'CSV'),
    ).resolves.toBeNull();
  });
});

describe('PrismaTailoringStore narrative document reference invariants', () => {
  const snapshotWithFrozenRows = () =>
    MatrixRevisionSnapshotSchema.parse({
      ...(storedMatrixRevision().snapshot as Record<string, unknown>),
      requirements: [
        {
          id: SOURCE_REQUIREMENT_ID,
          sourceTag: 'T3-1',
          verbatimText: 'The synthetic project shall retain its qualification evidence.',
          sourceModality: 'shall',
          locator: { page: 1, section: 'T3.1', additional: {} },
          parentId: null,
          ordinal: 0,
          provenance: 'STRUCTURED_IMPORT',
          createdAt: FIXED_DATE.toISOString(),
          assessment: {
            id: ASSESSMENT_ID,
            applicability: 'APPLICABLE',
            tailoringScheme: null,
            code: null,
            codeDefinition: null,
            rationale: null,
            adjudicatedByPersonId: PERSON_ID,
            adjudicatedAt: FIXED_DATE.toISOString(),
            assistantRunId: null,
            assistantProposalId: null,
            evidence: [],
            gap: {
              id: FROZEN_GAP_ID,
              condition: 'The requirement is not met in this project.',
              requiresExternalAcceptance: false,
              state: 'OPEN',
              supersedesGapId: null,
              supersededAt: null,
              closedAt: null,
              closedByPersonId: null,
              closureRationale: null,
              externalAcceptanceReference: null,
              externalAcceptedAt: null,
              createdAt: FIXED_DATE.toISOString(),
              closureActions: [],
            },
          },
        },
      ],
    });

  it('accepts narratives and roadmap gap claims that stay inside the frozen revision', () => {
    const snapshot = snapshotWithFrozenRows();

    expect(
      invalidNarrativeDocumentReference(
        snapshot,
        implementationGuideContent({
          requirementNarratives: [
            {
              sourceRequirementId: SOURCE_REQUIREMENT_ID,
              whyItExists: 'The frozen requirement remains in scope.',
              currentPosition: null,
              requiredAction: null,
              closureTest: null,
            },
          ],
        }),
      ),
    ).toBeNull();
    expect(
      invalidNarrativeDocumentReference(
        snapshot,
        closureRoadmapContent({
          gates: [
            {
              name: 'Gate 0',
              workPackages: [
                {
                  code: 'WP-01',
                  title: 'Close the frozen gap',
                  narrative: null,
                  gapIds: [FROZEN_GAP_ID],
                },
              ],
            },
          ],
        }),
      ),
    ).toBeNull();
  });

  it('names the first requirement or gap the frozen revision does not contain', () => {
    const snapshot = snapshotWithFrozenRows();

    expect(
      invalidNarrativeDocumentReference(
        snapshot,
        implementationGuideContent({
          requirementNarratives: [
            {
              sourceRequirementId: SECOND_SOURCE_REQUIREMENT_ID,
              whyItExists: 'This entry names a requirement outside the frozen revision.',
              currentPosition: null,
              requiredAction: null,
              closureTest: null,
            },
          ],
        }),
      ),
    ).toBe(
      `Requirement ${SECOND_SOURCE_REQUIREMENT_ID} is not part of the frozen matrix revision.`,
    );
    expect(
      invalidNarrativeDocumentReference(
        snapshot,
        closureRoadmapContent({
          gates: [
            {
              name: 'Gate 0',
              workPackages: [
                { code: 'WP-01', title: 'Claim a foreign gap', narrative: null, gapIds: [GAP_ID] },
              ],
            },
          ],
        }),
      ),
    ).toBe(`Gap ${GAP_ID} is not part of the frozen matrix revision.`);
  });
});

describe('PrismaTailoringStore narrative document creation idempotency', () => {
  it('keeps missing narrative drafts and artifact versions absent', async () => {
    const prisma = {
      narrativeDocumentDraft: { findFirst: vi.fn().mockResolvedValue(null) },
      narrativeDocumentArtifact: { findFirst: vi.fn().mockResolvedValue(null) },
    };
    const store = storeWith(prisma);

    await expect(
      store.findNarrativeDocumentDraft(ORGANIZATION_ID, MATRIX_REVISION_ID, 'IMPLEMENTATION_GUIDE'),
    ).resolves.toBeNull();
    await expect(
      store.findNarrativeDocumentArtifact(ORGANIZATION_ID, NARRATIVE_DOCUMENT_DRAFT_ID, 2),
    ).resolves.toBeNull();
  });

  it('creates the version-1 draft, its DOCX artifact, and its audit event together', async () => {
    const transaction = {
      matrixRevision: { findFirst: vi.fn().mockResolvedValue(storedMatrixRevision()) },
      narrativeDocumentDraft: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue(storedNarrativeDocumentDraft()),
      },
      narrativeDocumentArtifact: {
        create: vi.fn().mockResolvedValue(storedNarrativeDocumentArtifact()),
      },
    };
    const { store, audit } = transactionalStore(transaction);

    await expect(
      store.createNarrativeDocumentDraft(narrativeDocumentCreateWrite()),
    ).resolves.toMatchObject({
      kind: 'CREATED',
      draft: { id: NARRATIVE_DOCUMENT_DRAFT_ID, version: 1, artifacts: [{ version: 1 }] },
    });
    expect(transaction.narrativeDocumentDraft.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        kind: 'IMPLEMENTATION_GUIDE',
        version: 1,
        content: expect.objectContaining({ kind: 'IMPLEMENTATION_GUIDE' }),
      }),
    });
    expect(transaction.narrativeDocumentArtifact.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        version: 1,
        format: 'DOCX',
        rendererVersion: NARRATIVE_DOCUMENT_ARTIFACT_RENDERER_VERSION,
        contentSha256: expect.stringMatching(/^[0-9a-f]{64}$/),
      }),
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        action: 'tailoring.narrative_documents.created',
        objectType: 'NarrativeDocumentDraft',
        objectId: NARRATIVE_DOCUMENT_DRAFT_ID,
      }),
    );
  });

  it('preserves typed narrative-create absence, idempotency, and collision outcomes', async () => {
    const absent = transactionalStore({
      matrixRevision: { findFirst: vi.fn().mockResolvedValue(null) },
    });
    await expect(
      absent.store.createNarrativeDocumentDraft(narrativeDocumentCreateWrite()),
    ).resolves.toEqual({ kind: 'NOT_FOUND' });

    const existingArtifact = storedNarrativeDocumentArtifact();
    const existing = transactionalStore({
      matrixRevision: { findFirst: vi.fn().mockResolvedValue(storedMatrixRevision()) },
      narrativeDocumentDraft: {
        findFirst: vi.fn().mockResolvedValue(storedNarrativeDocumentDraft()),
        create: vi.fn(),
      },
      narrativeDocumentArtifact: { findMany: vi.fn().mockResolvedValue([existingArtifact]) },
    });
    await expect(
      existing.store.createNarrativeDocumentDraft(narrativeDocumentCreateWrite()),
    ).resolves.toMatchObject({
      kind: 'EXISTING',
      draft: { id: NARRATIVE_DOCUMENT_DRAFT_ID, artifacts: [{ version: 1 }] },
    });
    expect(existing.audit.record).not.toHaveBeenCalled();

    const uniqueFailure = { code: 'P2002' };
    const collisionWinner = storeWith({
      $transaction: vi.fn().mockRejectedValue(uniqueFailure),
      narrativeDocumentDraft: {
        findFirst: vi.fn().mockResolvedValue(storedNarrativeDocumentDraft()),
      },
      narrativeDocumentArtifact: { findMany: vi.fn().mockResolvedValue([existingArtifact]) },
    });
    await expect(
      collisionWinner.createNarrativeDocumentDraft(narrativeDocumentCreateWrite()),
    ).resolves.toMatchObject({ kind: 'EXISTING', draft: { id: NARRATIVE_DOCUMENT_DRAFT_ID } });

    const collisionWithoutWinner = storeWith({
      $transaction: vi.fn().mockRejectedValue(uniqueFailure),
      narrativeDocumentDraft: { findFirst: vi.fn().mockResolvedValue(null) },
    });
    await expect(
      collisionWithoutWinner.createNarrativeDocumentDraft(narrativeDocumentCreateWrite()),
    ).rejects.toBe(uniqueFailure);

    const operationalFailure = new Error('database unavailable');
    await expect(
      storeWith({
        $transaction: vi.fn().mockRejectedValue(operationalFailure),
      }).createNarrativeDocumentDraft(narrativeDocumentCreateWrite()),
    ).rejects.toBe(operationalFailure);
  });
});

describe('PrismaTailoringStore narrative document versioning', () => {
  it('does not invent a draft when the requested identifier is absent', async () => {
    const transaction = {
      narrativeDocumentDraft: {
        findFirst: vi.fn().mockResolvedValue(null),
        updateMany: vi.fn(),
      },
      matrixRevision: { findFirst: vi.fn() },
    };
    const { store, audit } = transactionalStore(transaction);

    await expect(
      store.updateNarrativeDocumentDraft(narrativeDocumentUpdateWrite()),
    ).resolves.toEqual({ kind: 'NOT_FOUND' });
    expect(transaction.matrixRevision.findFirst).not.toHaveBeenCalled();
    expect(transaction.narrativeDocumentDraft.updateMany).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('rejects a stale expected version before rewriting the draft', async () => {
    const transaction = {
      narrativeDocumentDraft: {
        findFirst: vi.fn().mockResolvedValue(storedNarrativeDocumentDraft({ version: 3 })),
        updateMany: vi.fn(),
      },
      matrixRevision: { findFirst: vi.fn() },
    };
    const { store, audit } = transactionalStore(transaction);

    await expect(
      store.updateNarrativeDocumentDraft(narrativeDocumentUpdateWrite()),
    ).resolves.toEqual({ kind: 'VERSION_CONFLICT', currentVersion: 3 });
    expect(transaction.matrixRevision.findFirst).not.toHaveBeenCalled();
    expect(transaction.narrativeDocumentDraft.updateMany).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('refuses content whose kind differs from the immutable draft kind', async () => {
    const transaction = {
      narrativeDocumentDraft: {
        findFirst: vi.fn().mockResolvedValue(storedNarrativeDocumentDraft()),
        updateMany: vi.fn(),
      },
      matrixRevision: { findFirst: vi.fn() },
    };
    const { store, audit } = transactionalStore(transaction);

    await expect(
      store.updateNarrativeDocumentDraft(
        narrativeDocumentUpdateWrite({
          request: { expectedVersion: 1, content: closureRoadmapContent() },
        }),
      ),
    ).resolves.toEqual({ kind: 'KIND_MISMATCH' });
    expect(transaction.matrixRevision.findFirst).not.toHaveBeenCalled();
    expect(transaction.narrativeDocumentDraft.updateMany).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('does not advance a draft when its immutable frozen revision is unexpectedly absent', async () => {
    const transaction = {
      narrativeDocumentDraft: {
        findFirst: vi.fn().mockResolvedValue(storedNarrativeDocumentDraft()),
        updateMany: vi.fn(),
      },
      matrixRevision: { findFirst: vi.fn().mockResolvedValue(null) },
    };
    const { store, audit } = transactionalStore(transaction);

    await expect(
      store.updateNarrativeDocumentDraft(narrativeDocumentUpdateWrite()),
    ).resolves.toEqual({ kind: 'NOT_FOUND' });
    expect(transaction.narrativeDocumentDraft.updateMany).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('names the out-of-revision reference instead of rewriting the draft', async () => {
    const transaction = {
      narrativeDocumentDraft: {
        findFirst: vi.fn().mockResolvedValue(storedNarrativeDocumentDraft()),
        updateMany: vi.fn(),
      },
      matrixRevision: { findFirst: vi.fn().mockResolvedValue(storedMatrixRevision()) },
    };
    const { store, audit } = transactionalStore(transaction);

    await expect(
      store.updateNarrativeDocumentDraft(
        narrativeDocumentUpdateWrite({
          request: {
            expectedVersion: 1,
            content: implementationGuideContent({
              requirementNarratives: [
                {
                  sourceRequirementId: SOURCE_REQUIREMENT_ID,
                  whyItExists: 'The empty frozen snapshot contains no requirement at all.',
                  currentPosition: null,
                  requiredAction: null,
                  closureTest: null,
                },
              ],
            }),
          },
        }),
      ),
    ).resolves.toEqual({
      kind: 'INVALID_REFERENCE',
      message: `Requirement ${SOURCE_REQUIREMENT_ID} is not part of the frozen matrix revision.`,
    });
    expect(transaction.narrativeDocumentDraft.updateMany).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('returns the latest version when an optimistic narrative edit loses a concurrent update', async () => {
    const transaction = {
      narrativeDocumentDraft: {
        findFirst: vi.fn().mockResolvedValue(storedNarrativeDocumentDraft()),
        findFirstOrThrow: vi.fn().mockResolvedValue({ version: 4 }),
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
      matrixRevision: { findFirst: vi.fn().mockResolvedValue(storedMatrixRevision()) },
    };
    const { store, audit } = transactionalStore(transaction);

    await expect(
      store.updateNarrativeDocumentDraft(narrativeDocumentUpdateWrite()),
    ).resolves.toEqual({ kind: 'VERSION_CONFLICT', currentVersion: 4 });
    expect(transaction.narrativeDocumentDraft.updateMany).toHaveBeenCalledWith({
      where: {
        organizationId: ORGANIZATION_ID,
        id: NARRATIVE_DOCUMENT_DRAFT_ID,
        version: 1,
      },
      data: expect.objectContaining({ version: 2 }),
    });
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('advances the draft by one version with its re-rendered DOCX and audit event', async () => {
    const updatedContent = implementationGuideContent({ title: 'Updated implementation guide' });
    const updatedRow = storedNarrativeDocumentDraft({ version: 2, content: updatedContent });
    const secondArtifact = storedNarrativeDocumentArtifact({
      id: '0190f000-0000-7000-8000-0000000000f6',
      version: 2,
    });
    const transaction = {
      narrativeDocumentDraft: {
        findFirst: vi.fn().mockResolvedValue(storedNarrativeDocumentDraft()),
        findFirstOrThrow: vi.fn().mockResolvedValue(updatedRow),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      matrixRevision: { findFirst: vi.fn().mockResolvedValue(storedMatrixRevision()) },
      narrativeDocumentArtifact: {
        create: vi.fn().mockResolvedValue(secondArtifact),
        findMany: vi.fn().mockResolvedValue([storedNarrativeDocumentArtifact(), secondArtifact]),
      },
    };
    const { store, audit } = transactionalStore(transaction);

    await expect(
      store.updateNarrativeDocumentDraft(narrativeDocumentUpdateWrite()),
    ).resolves.toMatchObject({
      kind: 'UPDATED',
      draft: {
        version: 2,
        content: { title: 'Updated implementation guide' },
        artifacts: [{ version: 1 }, { version: 2 }],
      },
    });
    expect(transaction.narrativeDocumentArtifact.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        version: 2,
        format: 'DOCX',
        rendererVersion: NARRATIVE_DOCUMENT_ARTIFACT_RENDERER_VERSION,
        contentSha256: expect.stringMatching(/^[0-9a-f]{64}$/),
      }),
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        action: 'tailoring.narrative_documents.updated',
        objectType: 'NarrativeDocumentDraft',
        objectId: NARRATIVE_DOCUMENT_DRAFT_ID,
      }),
    );
  });

  it('carries the draft kind with each stored artifact download', async () => {
    const prisma = {
      narrativeDocumentArtifact: {
        findFirst: vi.fn().mockResolvedValue(storedNarrativeDocumentArtifact()),
      },
      narrativeDocumentDraft: {
        findFirst: vi.fn().mockResolvedValue({ kind: 'IMPLEMENTATION_GUIDE' }),
      },
    };

    await expect(
      storeWith(prisma).findNarrativeDocumentArtifact(
        ORGANIZATION_ID,
        NARRATIVE_DOCUMENT_DRAFT_ID,
        1,
      ),
    ).resolves.toMatchObject({
      kind: 'IMPLEMENTATION_GUIDE',
      artifact: { version: 1, format: 'DOCX' },
      content: new Uint8Array(Buffer.from('frozen narrative docx')),
    });
  });
});
