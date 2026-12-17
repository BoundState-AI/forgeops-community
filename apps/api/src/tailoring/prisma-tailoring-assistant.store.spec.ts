// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';

import type { AuditService } from '../audit/audit.service';
import type { PrismaService } from '../infrastructure/database/prisma.service';
import { PrismaTailoringAssistantStore } from './prisma-tailoring-assistant.store';
import {
  AssistantContextConflictError,
  type AssistantDispositionWrite,
  type AssistantRunCreate,
} from './tailoring-assistant.store';

const ORGANIZATION_ID = '0190f000-0000-7000-8000-000000000001';
const PERSON_ID = '0190f000-0000-7000-8000-000000000021';
const PROJECT_ID = '0190f000-0000-7000-8000-000000000090';
const SOURCE_REQUIREMENT_ID = '0190f000-0000-7000-8000-000000000092';
const SCHEME_ID = '0190f000-0000-7000-8000-000000000093';
const RUN_ID = '0190f000-0000-7000-8000-000000000094';
const PROPOSAL_ID = '0190f000-0000-7000-8000-000000000095';

function dispositionWrite(
  overrides: Partial<AssistantDispositionWrite> = {},
): AssistantDispositionWrite {
  return {
    organizationId: ORGANIZATION_ID,
    actorPersonId: PERSON_ID,
    actorSessionId: null,
    assistantRunId: RUN_ID,
    action: 'ACCEPT',
    rejectionReason: null,
    assessment: null,
    evidence: [],
    ...overrides,
  };
}

/**
 * The advisory cell lock makes the lost-compare-and-set arm unreachable through
 * the real database in a deterministic test, exactly like the tailoring store's
 * equivalent guard. The mocked transaction scripts the race instead, the same
 * way `prisma-tailoring.store.spec.ts` proves its conflict outcomes.
 */
function dispositionStore(options: {
  run?: { inputAssessmentId: string | null } | null;
  proposal?: null;
  existingDisposition?: { id: string } | null;
  current?: { id: string } | null;
  retiredCount?: number;
  replacement?: { id: string } | null;
}): PrismaTailoringAssistantStore {
  const run =
    options.run === null
      ? null
      : {
          id: RUN_ID,
          projectId: PROJECT_ID,
          sourceRequirementId: SOURCE_REQUIREMENT_ID,
          tailoringSchemeId: SCHEME_ID,
          inputAssessmentId: options.run?.inputAssessmentId ?? null,
        };
  const proposal =
    options.proposal === null
      ? null
      : {
          id: PROPOSAL_ID,
          proposedApplicability: 'APPLICABLE',
          proposedTailoringCodeId: null,
          proposedRationale: 'The proposal the human is adjudicating.',
        };
  const transaction = {
    assistantRun: { findFirst: vi.fn().mockResolvedValue(run) },
    assistantProposal: { findFirst: vi.fn().mockResolvedValue(proposal) },
    assistantDisposition: {
      findFirst: vi.fn().mockResolvedValue(options.existingDisposition ?? null),
      create: vi.fn(),
    },
    $executeRaw: vi.fn().mockResolvedValue(0),
    $queryRaw: vi.fn().mockResolvedValue([{ id: SOURCE_REQUIREMENT_ID }]),
    tailoringAssessment: {
      findFirst: vi
        .fn()
        .mockResolvedValueOnce(options.current ?? null)
        .mockResolvedValue(options.replacement ?? null),
      updateMany: vi.fn().mockResolvedValue({ count: options.retiredCount ?? 1 }),
      create: vi.fn(),
    },
  };

  return new PrismaTailoringAssistantStore(
    {
      $transaction: vi.fn(async (callback: (value: typeof transaction) => unknown) =>
        callback(transaction),
      ),
    } as unknown as PrismaService,
    {} as AuditService,
  );
}

const ASSESSMENT_ID = '0190f000-0000-7000-8000-000000000096';
const PREDECESSOR_GAP_ID = '0190f000-0000-7000-8000-000000000097';
const EVIDENCE_ID = '0190f000-0000-7000-8000-000000000098';
const GAP_ID = '0190f000-0000-7000-8000-000000000099';
const ARTIFACT_DOCUMENT_REVISION_ID = '0190f000-0000-7000-8000-000000000100';
const REQUIREMENT_SET_ID = '0190f000-0000-7000-8000-000000000101';
const DOCUMENT_REVISION_ID = '0190f000-0000-7000-8000-000000000102';

function successfulDispositionHarness(options: {
  current?: { id: string } | null;
  inputAssessmentId?: string | null;
  previousGap?: { id: string; state: 'OPEN' | 'CLOSED' | 'SUPERSEDED' } | null;
  selectedCode?: { countsAsGap: boolean; requiresExternalAcceptance: boolean } | null;
  proposal?: {
    proposedApplicability: 'APPLICABLE' | 'NOT_APPLICABLE' | 'UNDETERMINED';
    proposedTailoringCodeId: string | null;
    proposedRationale: string | null;
  };
}) {
  const current = options.current ?? null;
  const proposal = {
    id: PROPOSAL_ID,
    proposedApplicability: 'APPLICABLE' as const,
    proposedTailoringCodeId: 'GAP-CODE',
    proposedRationale: 'The human accepted an unresolved documented condition.',
    ...options.proposal,
  };
  const run = {
    id: RUN_ID,
    projectId: PROJECT_ID,
    sourceRequirementId: SOURCE_REQUIREMENT_ID,
    tailoringSchemeId: SCHEME_ID,
    inputAssessmentId: options.inputAssessmentId ?? current?.id ?? null,
  };
  const transaction = {
    assistantRun: { findFirst: vi.fn().mockResolvedValue(run) },
    assistantProposal: { findFirst: vi.fn().mockResolvedValue(proposal) },
    assistantDisposition: {
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockImplementation(async ({ data }) => data),
    },
    $executeRaw: vi.fn().mockResolvedValue(0),
    $queryRaw: vi.fn().mockResolvedValue([{ id: SOURCE_REQUIREMENT_ID }]),
    tailoringAssessment: {
      findFirst: vi.fn().mockResolvedValue(current),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      create: vi.fn().mockResolvedValue({ id: ASSESSMENT_ID }),
    },
    tailoringEvidenceLink: {
      count: vi.fn().mockResolvedValue(0),
      create: vi.fn().mockResolvedValue({ id: EVIDENCE_ID }),
    },
    tailoringCode: {
      findFirst: vi.fn().mockResolvedValue(options.selectedCode ?? null),
    },
    gap: {
      findFirst: vi.fn().mockResolvedValue(options.previousGap ?? null),
      update: vi.fn().mockResolvedValue({}),
      create: vi.fn().mockResolvedValue({ id: GAP_ID }),
    },
  };
  const audit = { record: vi.fn().mockResolvedValue({}) };
  const store = new PrismaTailoringAssistantStore(
    {
      $transaction: vi.fn(async (callback: (value: typeof transaction) => unknown) =>
        callback(transaction),
      ),
    } as unknown as PrismaService,
    audit as unknown as AuditService,
  );

  return { store, transaction, audit };
}

function assistantContextHarness(options: {
  project?: { id: string; programId: string } | null;
  requirement?: Record<string, unknown> | null;
  scheme?: { id: string; projectId: string; name: string; description: string | null } | null;
  codes?: readonly Record<string, unknown>[];
  assessment?: Record<string, unknown> | null;
  scopeClaims?: readonly Record<string, unknown>[];
  evidenceLinks?: readonly Record<string, unknown>[];
}) {
  const requirement = {
    id: SOURCE_REQUIREMENT_ID,
    organizationId: ORGANIZATION_ID,
    requirementSetId: REQUIREMENT_SET_ID,
    documentRevisionId: DOCUMENT_REVISION_ID,
    sourceTag: 'REQ-101',
    verbatimText: 'The exact immutable requirement wording.',
    sourceModality: 'shall',
    locatorPage: 1,
    locatorSection: '1.1',
    locatorAdditional: {},
    parentId: null,
    ordinal: 0,
    provenance: 'STRUCTURED_IMPORT',
    createdAt: new Date('2026-08-03T00:00:00.000Z'),
    ...options.requirement,
  };
  const prisma = {
    project: {
      findFirst: vi
        .fn()
        .mockResolvedValue(
          options.project === undefined ? { id: PROJECT_ID, programId: RUN_ID } : options.project,
        ),
    },
    sourceRequirement: {
      findFirst: vi
        .fn()
        .mockResolvedValue(options.requirement === undefined ? requirement : options.requirement),
    },
    tailoringScheme: {
      findFirst: vi.fn().mockResolvedValue(
        options.scheme === undefined
          ? {
              id: SCHEME_ID,
              projectId: PROJECT_ID,
              name: 'Semantic scheme',
              description: 'A fixture scheme with immutable T3 code semantics.',
            }
          : options.scheme,
      ),
    },
    tailoringCode: {
      findMany: vi.fn().mockResolvedValue(
        options.codes ?? [
          {
            id: '0190f000-0000-7000-8000-000000000103',
            codeId: 'GAP-CODE',
            label: 'Gap',
            definition: 'A gap requiring evidence and external acceptance.',
            requiresRationale: true,
            requiresEvidence: true,
            countsAsGap: true,
            requiresExternalAcceptance: true,
            isTerminal: true,
          },
        ],
      ),
    },
    tailoringAssessment: {
      findFirst: vi.fn().mockResolvedValue(options.assessment ?? null),
    },
    projectScopeClaim: {
      findMany: vi.fn().mockResolvedValue(options.scopeClaims ?? []),
    },
    tailoringEvidenceLink: {
      findMany: vi.fn().mockResolvedValue(options.evidenceLinks ?? []),
    },
  };
  const store = new PrismaTailoringAssistantStore(
    prisma as unknown as PrismaService,
    {} as AuditService,
  );

  return { store, prisma };
}

describe('PrismaTailoringAssistantStore T3 context snapshots', () => {
  it('loads only frozen artifact evidence bound to the current assessment and preserves every code semantic flag', async () => {
    const assessment = {
      id: ASSESSMENT_ID,
      organizationId: ORGANIZATION_ID,
      projectId: PROJECT_ID,
      sourceRequirementId: SOURCE_REQUIREMENT_ID,
      applicability: 'APPLICABLE',
      tailoringSchemeId: SCHEME_ID,
      code: 'GAP-CODE',
      rationale: 'A prior human assessment is authoritative until superseded.',
      adjudicatedByPersonId: PERSON_ID,
      adjudicatedAt: new Date('2026-08-03T00:00:00.000Z'),
      supersedesAssessmentId: null,
      supersededAt: null,
      assistantRunId: null,
      assistantProposalId: null,
    };
    const harness = assistantContextHarness({
      assessment,
      scopeClaims: [
        {
          id: '0190f000-0000-7000-8000-000000000104',
          projectId: PROJECT_ID,
          sourceRequirementId: null,
          statement: 'This is a project-wide scope claim.',
          sourceLabel: 'Scope baseline',
        },
      ],
      evidenceLinks: [
        {
          id: EVIDENCE_ID,
          projectId: PROJECT_ID,
          sourceRequirementId: SOURCE_REQUIREMENT_ID,
          tailoringAssessmentId: ASSESSMENT_ID,
          artifactDocumentRevisionId: ARTIFACT_DOCUMENT_REVISION_ID,
          summary: 'A frozen inspection record supports the current assessment.',
          sourceLabel: 'Inspection record 100',
        },
      ],
    });

    await expect(
      harness.store.loadContext(
        ORGANIZATION_ID,
        PROJECT_ID,
        REQUIREMENT_SET_ID,
        SOURCE_REQUIREMENT_ID,
      ),
    ).resolves.toMatchObject({
      kind: 'FOUND',
      currentAssessment: { id: ASSESSMENT_ID },
      tailoringScheme: {
        codes: [
          {
            id: 'GAP-CODE',
            requiresRationale: true,
            requiresEvidence: true,
            countsAsGap: true,
            requiresExternalAcceptance: true,
            isTerminal: true,
          },
        ],
      },
      evidenceSummaries: [
        {
          id: EVIDENCE_ID,
          tailoringAssessmentId: ASSESSMENT_ID,
          artifactDocumentRevisionId: ARTIFACT_DOCUMENT_REVISION_ID,
        },
      ],
    });

    expect(harness.prisma.tailoringEvidenceLink.findMany).toHaveBeenCalledWith({
      where: {
        organizationId: ORGANIZATION_ID,
        projectId: PROJECT_ID,
        sourceRequirementId: SOURCE_REQUIREMENT_ID,
        tailoringAssessmentId: ASSESSMENT_ID,
        artifactDocumentRevisionId: { not: null },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
  });

  it('does not include legacy free-text evidence when a matrix cell has no current assessment', async () => {
    const harness = assistantContextHarness({ assessment: null });

    await expect(
      harness.store.loadContext(
        ORGANIZATION_ID,
        PROJECT_ID,
        REQUIREMENT_SET_ID,
        SOURCE_REQUIREMENT_ID,
      ),
    ).resolves.toMatchObject({ kind: 'FOUND', currentAssessment: null, evidenceSummaries: [] });

    expect(harness.prisma.tailoringEvidenceLink.findMany).not.toHaveBeenCalled();
  });

  it('keeps unavailable inputs and inactive scheme state distinct from a valid empty-evidence context', async () => {
    const missing = assistantContextHarness({ project: null });
    const noScheme = assistantContextHarness({ scheme: null });

    await expect(
      missing.store.loadContext(
        ORGANIZATION_ID,
        PROJECT_ID,
        REQUIREMENT_SET_ID,
        SOURCE_REQUIREMENT_ID,
      ),
    ).resolves.toEqual({ kind: 'NOT_FOUND' });
    await expect(
      noScheme.store.loadContext(
        ORGANIZATION_ID,
        PROJECT_ID,
        REQUIREMENT_SET_ID,
        SOURCE_REQUIREMENT_ID,
      ),
    ).resolves.toEqual({ kind: 'NO_ACTIVE_SCHEME' });
  });
});

describe('PrismaTailoringAssistantStore assistant-request concurrency outcomes', () => {
  it('limits matrix summaries to tailoring proposal runs', async () => {
    const prisma = {
      assistantRun: { findMany: vi.fn().mockResolvedValue([]) },
      assistantProposal: { findMany: vi.fn().mockResolvedValue([]) },
      assistantRunFailure: { findMany: vi.fn().mockResolvedValue([]) },
      assistantDisposition: { findMany: vi.fn().mockResolvedValue([]) },
    };
    const store = new PrismaTailoringAssistantStore(
      prisma as unknown as PrismaService,
      {} as AuditService,
    );

    await expect(
      store.latestRunSummaries(ORGANIZATION_ID, PROJECT_ID, REQUIREMENT_SET_ID, [
        SOURCE_REQUIREMENT_ID,
      ]),
    ).resolves.toEqual(new Map());

    expect(prisma.assistantRun.findMany).toHaveBeenCalledWith({
      where: {
        organizationId: ORGANIZATION_ID,
        projectId: PROJECT_ID,
        requirementSetId: REQUIREMENT_SET_ID,
        kind: 'TAILORING_PROPOSAL',
        sourceRequirementId: { in: [SOURCE_REQUIREMENT_ID] },
      },
      orderBy: [{ requestedAt: 'desc' }, { id: 'desc' }],
    });
  });

  it('translates a database snapshot rejection into a retriable context conflict', async () => {
    const store = new PrismaTailoringAssistantStore(
      {
        $transaction: vi
          .fn()
          .mockRejectedValue(
            new Error(
              'AssistantRun context snapshot must exactly match the selected scheme, scope claims, and evidence summaries',
            ),
          ),
      } as unknown as PrismaService,
      {} as AuditService,
    );
    const write = {
      id: RUN_ID,
      organizationId: ORGANIZATION_ID,
      actorPersonId: PERSON_ID,
      actorSessionId: null,
      retryOfAssistantRunId: null,
      input: {
        projectId: PROJECT_ID,
        sourceRequirementId: SOURCE_REQUIREMENT_ID,
      } as AssistantRunCreate['input'],
      inputSha256: 'a'.repeat(64),
      model: 'gpt-5.6-terra',
      reasoningLevel: 'high',
      promptTemplateVersion: 't3-test',
      requestedAt: new Date(),
    } satisfies AssistantRunCreate;

    await expect(store.createRun(write)).rejects.toBeInstanceOf(AssistantContextConflictError);
  });

  it('rethrows a non-Error transaction failure without misclassifying it as a context conflict', async () => {
    const failure = { reason: 'database transport closed' };
    const store = new PrismaTailoringAssistantStore(
      {
        $transaction: vi.fn().mockRejectedValue(failure),
      } as unknown as PrismaService,
      {} as AuditService,
    );
    const write = {
      id: RUN_ID,
      organizationId: ORGANIZATION_ID,
      actorPersonId: PERSON_ID,
      actorSessionId: null,
      retryOfAssistantRunId: null,
      input: {
        projectId: PROJECT_ID,
        sourceRequirementId: SOURCE_REQUIREMENT_ID,
      } as AssistantRunCreate['input'],
      inputSha256: 'a'.repeat(64),
      model: 'gpt-5.6-terra',
      reasoningLevel: 'high',
      promptTemplateVersion: 't3-test',
      requestedAt: new Date(),
    } satisfies AssistantRunCreate;

    await expect(store.createRun(write)).rejects.toBe(failure);
  });
});

describe('PrismaTailoringAssistantStore disposition conflict outcomes', () => {
  it('reports a missing run, missing proposal, or prior disposition as typed verdicts', async () => {
    await expect(
      dispositionStore({ run: null }).recordDisposition(dispositionWrite()),
    ).resolves.toEqual({ kind: 'NOT_FOUND' });
    await expect(
      dispositionStore({ proposal: null }).recordDisposition(dispositionWrite()),
    ).resolves.toEqual({ kind: 'NOT_PROPOSED' });
    await expect(
      dispositionStore({ existingDisposition: { id: PROPOSAL_ID } }).recordDisposition(
        dispositionWrite(),
      ),
    ).resolves.toEqual({ kind: 'ALREADY_DISPOSED' });
  });

  it('refuses to accept when the current assessment is not the one the run saw', async () => {
    await expect(
      dispositionStore({
        run: { inputAssessmentId: 'seen' },
        current: { id: 'newer' },
      }).recordDisposition(dispositionWrite()),
    ).resolves.toEqual({ kind: 'PREDECESSOR_CONFLICT', currentAssessmentId: 'newer' });

    await expect(
      dispositionStore({
        run: { inputAssessmentId: 'seen' },
        current: null,
      }).recordDisposition(dispositionWrite()),
    ).resolves.toEqual({ kind: 'PREDECESSOR_CONFLICT', currentAssessmentId: null });
  });

  it('reports a lost compare-and-set with the replacement it can observe', async () => {
    await expect(
      dispositionStore({
        run: { inputAssessmentId: 'current' },
        current: { id: 'current' },
        retiredCount: 0,
        replacement: { id: 'replacement' },
      }).recordDisposition(dispositionWrite()),
    ).resolves.toEqual({ kind: 'PREDECESSOR_CONFLICT', currentAssessmentId: 'replacement' });

    await expect(
      dispositionStore({
        run: { inputAssessmentId: 'current' },
        current: { id: 'current' },
        retiredCount: 0,
        replacement: null,
      }).recordDisposition(dispositionWrite()),
    ).resolves.toEqual({ kind: 'PREDECESSOR_CONFLICT', currentAssessmentId: null });
  });

  it('refuses an accepting disposition whose caller supplied no assessment values', async () => {
    await expect(
      dispositionStore({}).recordDisposition(
        dispositionWrite({ action: 'EDIT_AND_ACCEPT', assessment: null }),
      ),
    ).rejects.toThrow(/must supply assessment values/i);
  });

  it('maps a stale evidence artifact trigger failure to a typed outcome', async () => {
    const store = new PrismaTailoringAssistantStore(
      {
        $transaction: vi
          .fn()
          .mockRejectedValue(
            new Error(
              'Tailoring evidence must cite a frozen document revision with release provenance',
            ),
          ),
      } as unknown as PrismaService,
      {} as AuditService,
    );

    await expect(store.recordDisposition(dispositionWrite())).resolves.toEqual({
      kind: 'EVIDENCE_UNAVAILABLE',
    });
  });
});

describe('PrismaTailoringAssistantStore T3 human-authoritative dispositions', () => {
  it('records human-selected artifact evidence and opens a typed semantic gap in the same disposition', async () => {
    const harness = successfulDispositionHarness({
      selectedCode: { countsAsGap: true, requiresExternalAcceptance: true },
    });

    await expect(
      harness.store.recordDisposition(
        dispositionWrite({
          action: 'EDIT_AND_ACCEPT',
          assessment: {
            applicability: 'APPLICABLE',
            code: 'GAP-CODE',
            rationale: 'The human accepted an unresolved documented condition.',
          },
          evidence: [
            {
              artifactDocumentRevisionId: ARTIFACT_DOCUMENT_REVISION_ID,
              summary: 'A frozen inspection record supports the human assessment.',
              sourceLabel: 'Inspection record 100',
            },
          ],
        }),
      ),
    ).resolves.toMatchObject({ kind: 'RECORDED', disposition: { action: 'EDIT_AND_ACCEPT' } });

    expect(harness.transaction.tailoringAssessment.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        organizationId: ORGANIZATION_ID,
        projectId: PROJECT_ID,
        sourceRequirementId: SOURCE_REQUIREMENT_ID,
        code: 'GAP-CODE',
        assistantRunId: RUN_ID,
        assistantProposalId: PROPOSAL_ID,
      }),
    });
    expect(harness.transaction.tailoringEvidenceLink.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        organizationId: ORGANIZATION_ID,
        projectId: PROJECT_ID,
        sourceRequirementId: SOURCE_REQUIREMENT_ID,
        artifactDocumentRevisionId: ARTIFACT_DOCUMENT_REVISION_ID,
        summary: 'A frozen inspection record supports the human assessment.',
        sourceLabel: 'Inspection record 100',
      }),
    });
    expect(harness.transaction.tailoringCode.findFirst).toHaveBeenCalledWith({
      where: {
        organizationId: ORGANIZATION_ID,
        tailoringSchemeId: SCHEME_ID,
        codeId: 'GAP-CODE',
      },
      select: { countsAsGap: true, requiresExternalAcceptance: true },
    });
    expect(harness.transaction.gap.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        organizationId: ORGANIZATION_ID,
        projectId: PROJECT_ID,
        sourceRequirementId: SOURCE_REQUIREMENT_ID,
        condition: 'The human accepted an unresolved documented condition.',
        requiresExternalAcceptance: true,
        supersedesGapId: null,
      }),
    });
    expect(harness.audit.record.mock.calls.map(([, event]) => event.action)).toEqual([
      'tailoring.assessments.record',
      'tailoring.evidence.recorded',
      'tailoring.gaps.opened',
      'tailoring.assistant.edited_and_accepted',
    ]);
  });

  it('supersedes an open predecessor gap and links the successor to the replacement assessment', async () => {
    const harness = successfulDispositionHarness({
      current: { id: ASSESSMENT_ID },
      previousGap: { id: PREDECESSOR_GAP_ID, state: 'OPEN' },
      selectedCode: { countsAsGap: true, requiresExternalAcceptance: false },
    });

    await expect(
      harness.store.recordDisposition(dispositionWrite({ action: 'ACCEPT', assessment: null })),
    ).resolves.toMatchObject({ kind: 'RECORDED', disposition: { action: 'ACCEPT' } });

    expect(harness.transaction.tailoringAssessment.updateMany).toHaveBeenCalledWith({
      where: {
        id: ASSESSMENT_ID,
        organizationId: ORGANIZATION_ID,
        projectId: PROJECT_ID,
        sourceRequirementId: SOURCE_REQUIREMENT_ID,
        supersededAt: null,
      },
      data: { supersededAt: expect.any(Date) },
    });
    expect(harness.transaction.gap.update).toHaveBeenCalledWith({
      where: { id: PREDECESSOR_GAP_ID },
      data: { state: 'SUPERSEDED', supersededAt: expect.any(Date) },
    });
    expect(harness.transaction.gap.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        supersedesGapId: PREDECESSOR_GAP_ID,
        requiresExternalAcceptance: false,
      }),
    });
    expect(harness.audit.record.mock.calls.map(([, event]) => event.action)).toEqual([
      'tailoring.assessments.record',
      'tailoring.gaps.superseded',
      'tailoring.gaps.opened',
      'tailoring.assistant.accepted',
    ]);
  });

  it('leaves a closed predecessor gap immutable and does not invent a replacement gap for a non-gap code', async () => {
    const harness = successfulDispositionHarness({
      current: { id: ASSESSMENT_ID },
      previousGap: { id: PREDECESSOR_GAP_ID, state: 'CLOSED' },
      selectedCode: { countsAsGap: false, requiresExternalAcceptance: false },
      proposal: {
        proposedApplicability: 'APPLICABLE',
        proposedTailoringCodeId: 'NON-GAP-CODE',
        proposedRationale: 'The successor human assessment no longer counts as a gap.',
      },
    });

    await expect(
      harness.store.recordDisposition(dispositionWrite({ action: 'ACCEPT', assessment: null })),
    ).resolves.toMatchObject({ kind: 'RECORDED', disposition: { action: 'ACCEPT' } });

    expect(harness.transaction.gap.update).not.toHaveBeenCalled();
    expect(harness.transaction.gap.create).not.toHaveBeenCalled();
    expect(harness.transaction.tailoringAssessment.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ supersedesAssessmentId: ASSESSMENT_ID }),
    });
    expect(harness.audit.record.mock.calls.map(([, event]) => event.action)).toEqual([
      'tailoring.assessments.record',
      'tailoring.assistant.accepted',
    ]);
  });

  it('keeps a rejection advisory: it creates no assessment, evidence, code lookup, or gap', async () => {
    const harness = successfulDispositionHarness({
      selectedCode: { countsAsGap: true, requiresExternalAcceptance: true },
    });

    await expect(
      harness.store.recordDisposition(
        dispositionWrite({
          action: 'REJECT',
          rejectionReason: 'The human rejected the proposal after reviewing the immutable source.',
          assessment: null,
        }),
      ),
    ).resolves.toMatchObject({
      kind: 'RECORDED',
      disposition: { action: 'REJECT', assessmentId: null },
    });

    expect(harness.transaction.tailoringAssessment.create).not.toHaveBeenCalled();
    expect(harness.transaction.tailoringEvidenceLink.create).not.toHaveBeenCalled();
    expect(harness.transaction.tailoringCode.findFirst).not.toHaveBeenCalled();
    expect(harness.transaction.gap.create).not.toHaveBeenCalled();
    expect(harness.audit.record.mock.calls.map(([, event]) => event.action)).toEqual([
      'tailoring.assistant.rejected',
    ]);
  });

  it('supports an internal legacy writer with no evidence field for a code-free human assessment', async () => {
    const harness = successfulDispositionHarness({ selectedCode: null });
    const legacyWrite = {
      ...dispositionWrite({
        action: 'EDIT_AND_ACCEPT',
        assessment: { applicability: 'APPLICABLE', code: null, rationale: null },
      }),
      evidence: undefined,
    } as unknown as AssistantDispositionWrite;

    await expect(harness.store.recordDisposition(legacyWrite)).resolves.toMatchObject({
      kind: 'RECORDED',
      disposition: { action: 'EDIT_AND_ACCEPT' },
    });

    expect(harness.transaction.tailoringEvidenceLink.create).not.toHaveBeenCalled();
    expect(harness.transaction.tailoringCode.findFirst).not.toHaveBeenCalled();
    expect(harness.transaction.gap.create).not.toHaveBeenCalled();
  });

  it('defends the gap invariant even if an internal caller bypasses service-level rationale validation', async () => {
    const harness = successfulDispositionHarness({
      selectedCode: { countsAsGap: true, requiresExternalAcceptance: false },
    });

    await expect(
      harness.store.recordDisposition(
        dispositionWrite({
          action: 'EDIT_AND_ACCEPT',
          assessment: { applicability: 'APPLICABLE', code: 'GAP-CODE', rationale: null },
        }),
      ),
    ).rejects.toThrow(
      /gap-counting assistant disposition reached persistence without a rationale/i,
    );

    expect(harness.transaction.gap.create).not.toHaveBeenCalled();
  });
});
