// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import {
  ApplicabilitySchema,
  AssistantDispositionRequestSchema,
  AssistantRunSchema,
  AssistantRunSummarySchema,
  assessmentRequiresRationale,
  canonicalNotApplicablePayload,
  DEFAULT_REQUIREMENT_STATUS_PROJECTION,
  GapCloseRequestSchema,
  GapSchema,
  GapWorkItemCreateRequestSchema,
  MatrixRowSchema,
  ProjectScopeClaimCreateRequestSchema,
  ProvenanceSchema,
  RequirementImportEnvelopeSchema,
  RequirementImportRequestSchema,
  RequirementImportRowSchema,
  RequirementLocatorSchema,
  RequirementStatusAxisInputSchema,
  SourceRequirementSchema,
  TailoringAssessmentHistoryQuerySchema,
  TailoringAssessmentInputSchema,
  TailoringApplicabilityRequestInputSchema,
  TailoringAssistantInputSchema,
  TailoringAssistantProposalSchema,
  TailoringAssistantRequestSchema,
  TailoringCodeDefinitionSchema,
  TailoringEvidenceArtifactSchema,
  TailoringEvidenceInputSchema,
  TailoringEvidenceSummarySchema,
  TailoringMatrixQuerySchema,
  TailoringRequirementSetListQuerySchema,
  TailoringSchemeAdministrationSchema,
  TailoringSchemeCreateRequestSchema,
} from './tailoring';

const DIGEST = 'a'.repeat(64);
const UUID = '0190f000-0000-7000-8000-000000000001';

describe('M2.3: NOT_APPLICABLE approval contracts', () => {
  it('canonicalizes both empty and populated version-bound payloads', () => {
    expect(
      canonicalNotApplicablePayload({
        tailoringSchemeId: null,
        code: null,
        rationale: '  Not in the approved project scope.  ',
        supersedesAssessmentId: null,
      }),
    ).toBe('NOT_APPLICABLE|null|null|Not in the approved project scope.|null');
    expect(
      canonicalNotApplicablePayload({
        tailoringSchemeId: '0190F000-0000-7000-8000-000000000002',
        code: 'OUT-OF-SCOPE',
        rationale: 'Approved exclusion.',
        supersedesAssessmentId: '0190F000-0000-7000-8000-000000000003',
      }),
    ).toBe(
      'NOT_APPLICABLE|0190f000-0000-7000-8000-000000000002|OUT-OF-SCOPE|Approved exclusion.|0190f000-0000-7000-8000-000000000003',
    );
  });

  it('requires a scheme exactly when the requested payload carries a code', () => {
    const request = {
      projectId: UUID,
      sourceRequirementId: UUID,
      applicability: 'NOT_APPLICABLE',
      rationale: 'The requirement is outside the approved project boundary.',
    };

    expect(TailoringApplicabilityRequestInputSchema.safeParse(request).success).toBe(true);
    expect(
      TailoringApplicabilityRequestInputSchema.safeParse({ ...request, code: 'OUT-OF-SCOPE' })
        .success,
    ).toBe(false);
    expect(
      TailoringApplicabilityRequestInputSchema.safeParse({
        ...request,
        tailoringSchemeId: UUID,
        code: 'OUT-OF-SCOPE',
      }).success,
    ).toBe(true);
  });
});

function importRequest(overrides: Record<string, unknown> = {}) {
  return {
    documentRevisionId: UUID,
    sourceFileSha256: DIGEST,
    sourceFileName: 'synthetic-corpus.csv',
    rows: [{ sourceTag: '4.2.1', verbatimText: 'The coating shall be applied.' }],
    ...overrides,
  };
}

describe('T1: a source tag is opaque', () => {
  it('accepts whatever addressing a corpus uses, without parsing any of it', () => {
    // Three real addressing styles from three different corpora. A tool that
    // validates one of these is a tool for one customer — which is the failure
    // [D-0042] names when it says pilot facts are not product vocabulary.
    for (const sourceTag of ['AMR-51(e)', '4.2.1', 'REQ_0007', '§7.3.2 a) 1)', 'C-14']) {
      expect(
        RequirementImportRowSchema.safeParse({ sourceTag, verbatimText: 'text' }).success,
        sourceTag,
      ).toBe(true);
    }
  });

  it('refuses a blank tag, because a row nobody can cite is not a requirement', () => {
    for (const sourceTag of ['', '   ']) {
      expect(
        RequirementImportRowSchema.safeParse({ sourceTag, verbatimText: 'text' }).success,
      ).toBe(false);
    }
  });
});

describe('T1: source wording and modality are preserved as written', () => {
  it('keeps the modal verb exactly as the source spelled it', () => {
    // [D-0042]: shall/should/may/can is not a universal enum. Older standards,
    // contracts and translations use forms no modern style guide admits, and a
    // fixed enum would either reject them or silently map them to something the
    // source did not say.
    for (const sourceModality of ['shall', 'Shall', 'SHALL', 'must', 'will', 'is to', 'doit']) {
      const parsed = RequirementImportRowSchema.safeParse({
        sourceTag: '1',
        verbatimText: 'text',
        sourceModality,
      });

      expect(parsed.success, sourceModality).toBe(true);
      expect(parsed.success && parsed.data.sourceModality).toBe(sourceModality);
    }
  });

  it('carries no normativity classification at all', () => {
    // Deliberate absence. A normalized classification is an *attributed*
    // interpretation, and there is no attribution mechanism until AssistantRun
    // exists. A column here now would invite something to fill it unattributed —
    // which is precisely the "model quietly becomes authoritative" failure.
    const shape = Object.keys(SourceRequirementSchema.shape);

    expect(shape).not.toContain('normativity');
    expect(shape).not.toContain('obligationType');
    expect(shape).toContain('sourceModality');
    expect(shape).toContain('verbatimText');
  });

  it('does not trim, collapse or otherwise tidy stored verbatim text', () => {
    // The stored record must be able to hold text the source wrapped, indented
    // or spaced oddly. Tidying it here would make the stored words differ from
    // the source words while every test still passed.
    const awkward = 'The coating shall be\n  not less than 250 µm   when measured.';
    const parsed = SourceRequirementSchema.safeParse({
      id: UUID,
      organizationId: UUID,
      documentRevisionId: UUID,
      sourceTag: '4.2.1',
      verbatimText: awkward,
      sourceModality: 'shall',
      locator: RequirementLocatorSchema.parse({}),
      parentId: null,
      ordinal: 0,
      provenance: 'STRUCTURED_IMPORT',
      createdAt: '2026-08-02T12:00:00.000Z',
    });

    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data.verbatimText).toBe(awkward);
  });

  it('does not trim stored verbatim text, because trim is a transform', () => {
    // The defect this catches: `z.string().trim()` rewrites the value rather
    // than checking it, so the importer silently stored text that differed from
    // the source. The original test for this used internal newlines only and
    // passed throughout. Leading and trailing whitespace is the case that
    // distinguishes a check from a transform.
    const padded = '  The coating shall be applied.  ';
    const parsed = RequirementImportRowSchema.safeParse({ sourceTag: '1', verbatimText: padded });

    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data.verbatimText).toBe(padded);
  });

  it('still trims a source tag, which is an identifier rather than content', () => {
    const parsed = RequirementImportRowSchema.safeParse({
      sourceTag: '  4.1  ',
      verbatimText: 'text',
    });

    expect(parsed.success && parsed.data.sourceTag).toBe('4.1');
  });

  it('refuses an empty requirement', () => {
    expect(
      RequirementImportRowSchema.safeParse({ sourceTag: '1', verbatimText: '  ' }).success,
    ).toBe(false);
  });
});

describe('T1: the locator keeps whatever the corpus supplied', () => {
  it('preserves fields it has never heard of', () => {
    // The one place an open surface is right: a fixed locator shape would
    // discard the parts of a corpus's own addressing that do not fit, and the
    // trace claim the product makes is only as good as the address it can quote.
    const locator = RequirementLocatorSchema.parse({
      page: 12,
      section: '4.2.1',
      additional: { annex: 'B', table: '3', clauseLetter: 'e' },
    });

    expect(locator.additional).toEqual({ annex: 'B', table: '3', clauseLetter: 'e' });
  });

  it('defaults to empty rather than absent, so a locator is always readable', () => {
    const locator = RequirementLocatorSchema.parse({});

    expect(locator.page).toBeNull();
    expect(locator.section).toBeNull();
    expect(locator.additional).toEqual({});
  });

  it('accepts only positive PostgreSQL INTEGER page numbers', () => {
    for (const page of [0, -1, 2_147_483_648]) {
      expect(RequirementLocatorSchema.safeParse({ page }).success).toBe(false);
      expect(
        RequirementImportRowSchema.safeParse({ sourceTag: '1', verbatimText: 'text', page })
          .success,
      ).toBe(false);
    }

    expect(RequirementLocatorSchema.safeParse({ page: 2_147_483_647 }).success).toBe(true);
  });
});

describe('T1: an import is identified by its content', () => {
  it('requires a lowercase hex SHA-256 of the file', () => {
    // Name-based identity would let two different files claim the same import.
    for (const sourceFileSha256 of ['A'.repeat(64), 'a'.repeat(63), 'z'.repeat(64), '']) {
      expect(
        RequirementImportRequestSchema.safeParse(importRequest({ sourceFileSha256 })).success,
        sourceFileSha256.slice(0, 6),
      ).toBe(false);
    }

    expect(RequirementImportRequestSchema.safeParse(importRequest()).success).toBe(true);
  });

  it('refuses an import with no rows', () => {
    expect(RequirementImportRequestSchema.safeParse(importRequest({ rows: [] })).success).toBe(
      false,
    );
  });

  it('keeps row validation separate from the command envelope', () => {
    const malformedRow = importRequest({ rows: [{ sourceTag: '', verbatimText: '   ' }] });

    // The service accepts this envelope and asks the planner for numbered
    // feedback; a boundary that specifically needs a valid row still rejects it.
    expect(RequirementImportEnvelopeSchema.safeParse(malformedRow).success).toBe(true);
    expect(RequirementImportRequestSchema.safeParse(malformedRow).success).toBe(false);
  });
});

describe('T1: provenance is recorded at the point of storage', () => {
  it('admits human, structured-import, and model-extracted origins under D-0047', () => {
    expect([...ProvenanceSchema.options].sort()).toEqual([
      'HUMAN_ENTERED',
      'MODEL_EXTRACTED',
      'STRUCTURED_IMPORT',
    ]);
  });

  it('still refuses MODEL_PROPOSED on SourceRequirement', () => {
    // MODEL_PROPOSED is an assistant-proposal origin, not a source-row origin.
    // Extraction uses MODEL_EXTRACTED only after span verification and human
    // disposition ([D-0047]).
    expect(ProvenanceSchema.safeParse('MODEL_EXTRACTED').success).toBe(true);
    expect(ProvenanceSchema.safeParse('MODEL_PROPOSED').success).toBe(false);
  });
});

describe('T1: applicability is separate from the tailoring code', () => {
  it('distinguishes three states, including an honest unassessed one', () => {
    expect([...ApplicabilitySchema.options].sort()).toEqual([
      'APPLICABLE',
      'NOT_APPLICABLE',
      'UNDETERMINED',
    ]);
  });

  it('lets a requirement be applicable and not yet assessed', () => {
    // The state most rows occupy for most of a tailoring exercise. A vocabulary
    // that folds applicability into the code cannot express it, and would force
    // every untouched row to claim a compliance position nobody has taken.
    const parsed = TailoringAssessmentInputSchema.safeParse({
      projectId: UUID,
      sourceRequirementId: UUID,
      applicability: 'APPLICABLE',
    });

    expect(parsed.success).toBe(true);
    if (!parsed.success) {
      throw new Error('A plain applicable assessment fixture must remain valid.');
    }
    expect(parsed.data.code).toBeNull();
    expect(parsed.data.evidence).toEqual([]);
  });

  it('accepts arbitrary scheme-local code IDs, because the vocabulary is data', () => {
    // Codes from three different real schemes. [D-0042]: a fixed code set makes
    // the tool single-customer on its first commit.
    for (const code of ['CW', 'MEETS_INTENT', 'Partially Compliant', 'T-3', 'compliant']) {
      expect(
        TailoringAssessmentInputSchema.safeParse({
          projectId: UUID,
          sourceRequirementId: UUID,
          applicability: 'APPLICABLE',
          tailoringSchemeId: UUID,
          code,
          rationale: 'Because the synthetic fixture says so.',
        }).success,
        code,
      ).toBe(true);
    }
  });

  it('requires a defined-scheme reference before a code can be recorded', () => {
    expect(
      TailoringAssessmentInputSchema.safeParse({
        projectId: UUID,
        sourceRequirementId: UUID,
        applicability: 'APPLICABLE',
        code: 'SCHEME-LOCAL-CODE',
        rationale: 'A code is meaningful only inside its governing scheme.',
      }).success,
    ).toBe(false);
  });
});

describe('T1: a judgement carries its reason', () => {
  it('demands a rationale for ruling a requirement out', () => {
    // The single decision an auditor is most likely to challenge.
    expect(
      TailoringAssessmentInputSchema.safeParse({
        projectId: UUID,
        sourceRequirementId: UUID,
        applicability: 'NOT_APPLICABLE',
      }).success,
    ).toBe(false);
  });

  it('defers code-specific rationale semantics to the selected scheme', () => {
    expect(
      TailoringAssessmentInputSchema.safeParse({
        projectId: UUID,
        sourceRequirementId: UUID,
        applicability: 'APPLICABLE',
        tailoringSchemeId: UUID,
        code: 'CW',
      }).success,
    ).toBe(true);
  });

  it('asks nothing of a row that asserts nothing', () => {
    // Otherwise an untouched matrix demands hundreds of rationales for
    // positions nobody has taken, and the requirement becomes a nuisance people
    // route around — which is how a real control turns into a rubber stamp.
    expect(
      TailoringAssessmentInputSchema.safeParse({
        projectId: UUID,
        sourceRequirementId: UUID,
        applicability: 'UNDETERMINED',
      }).success,
    ).toBe(true);
  });

  it('refuses a rationale that is only whitespace', () => {
    expect(
      TailoringAssessmentInputSchema.safeParse({
        projectId: UUID,
        sourceRequirementId: UUID,
        applicability: 'NOT_APPLICABLE',
        rationale: '   ',
      }).success,
    ).toBe(false);
  });

  it('bounds a human rationale to the durable gap-condition contract', () => {
    const request = {
      projectId: UUID,
      sourceRequirementId: UUID,
      applicability: 'APPLICABLE' as const,
      rationale: 'r'.repeat(12_000),
    };

    expect(TailoringAssessmentInputSchema.safeParse(request).success).toBe(true);
    expect(
      TailoringAssessmentInputSchema.safeParse({ ...request, rationale: 'r'.repeat(12_001) })
        .success,
    ).toBe(false);
  });

  it('reports the non-code rule from the same predicate the schema uses', () => {
    // Code semantics come from the immutable selected scheme. This helper owns
    // only the structural not-applicable rule, so it cannot drift from the
    // schema's refinement while the database trigger resolves code data.
    expect(assessmentRequiresRationale('NOT_APPLICABLE')).toBe(true);
    expect(assessmentRequiresRationale('APPLICABLE')).toBe(false);
    expect(assessmentRequiresRationale('UNDETERMINED')).toBe(false);
  });

  it('keeps implementation, verification, and evidence as independent axes', () => {
    expect(
      RequirementStatusAxisInputSchema.safeParse({
        projectId: UUID,
        sourceRequirementId: UUID,
        axis: 'IMPLEMENTATION',
        status: 'IMPLEMENTED',
      }).success,
    ).toBe(true);
    expect(
      RequirementStatusAxisInputSchema.safeParse({
        projectId: UUID,
        sourceRequirementId: UUID,
        axis: 'IMPLEMENTATION',
        status: 'VERIFIED',
      }).success,
    ).toBe(false);
    expect(
      RequirementStatusAxisInputSchema.safeParse({
        projectId: UUID,
        sourceRequirementId: UUID,
        axis: 'EVIDENCE',
        status: 'AVAILABLE',
      }).success,
    ).toBe(true);
  });

  it('projects untouched dimensions as unattributed NOT_ASSESSED values', () => {
    expect(DEFAULT_REQUIREMENT_STATUS_PROJECTION).toEqual({
      applicability: {
        value: 'UNDETERMINED',
        source: 'LEGACY_DEFAULT',
        assessmentId: null,
        inheritedFromRequirementId: null,
        approverPersonId: null,
      },
      implementation: {
        status: 'NOT_ASSESSED',
        source: 'LEGACY_DEFAULT',
        axisVersionId: null,
        recordedByPersonId: null,
        recordedAt: null,
      },
      verification: {
        status: 'NOT_ASSESSED',
        source: 'LEGACY_DEFAULT',
        axisVersionId: null,
        recordedByPersonId: null,
        recordedAt: null,
      },
      evidence: {
        status: 'NOT_ASSESSED',
        source: 'LEGACY_DEFAULT',
        axisVersionId: null,
        recordedByPersonId: null,
        recordedAt: null,
      },
    });
  });
});

describe('T1: tailoring reads name their complete scope', () => {
  it('requires a project and a requirement set to read a matrix', () => {
    expect(
      TailoringMatrixQuerySchema.safeParse({ projectId: UUID, requirementSetId: UUID }).success,
    ).toBe(true);

    expect(TailoringMatrixQuerySchema.safeParse({ projectId: UUID }).success).toBe(false);
    expect(TailoringMatrixQuerySchema.safeParse({ requirementSetId: UUID }).success).toBe(false);
    expect(
      TailoringMatrixQuerySchema.safeParse({ projectId: 'not-a-uuid', requirementSetId: UUID })
        .success,
    ).toBe(false);
  });

  it('requires a project and a source requirement to read one cell history', () => {
    expect(
      TailoringAssessmentHistoryQuerySchema.safeParse({
        projectId: UUID,
        sourceRequirementId: UUID,
      }).success,
    ).toBe(true);
    expect(TailoringAssessmentHistoryQuerySchema.safeParse({ projectId: UUID }).success).toBe(
      false,
    );
  });

  it('requires a project context before listing selectable source corpora', () => {
    expect(TailoringRequirementSetListQuerySchema.safeParse({ projectId: UUID }).success).toBe(
      true,
    );
    expect(TailoringRequirementSetListQuerySchema.safeParse({}).success).toBe(false);
  });
});

describe('T3: tailoring schemes carry immutable, declarative code semantics', () => {
  const code = {
    id: 'GAP-REQUIRES-EXTERNAL-ACCEPTANCE',
    label: 'Gap requiring external acceptance',
    definition: 'The requirement is applicable, but closure needs an outside acceptance.',
  };

  it('defaults a code to a rationale-backed, non-gap judgement', () => {
    expect(TailoringCodeDefinitionSchema.parse(code)).toMatchObject({
      ...code,
      requiresRationale: true,
      requiresEvidence: false,
      countsAsGap: false,
      requiresExternalAcceptance: false,
      isTerminal: false,
    });
  });

  it('defaults a successor scheme to active with no description while retaining every code semantic', () => {
    expect(
      TailoringSchemeCreateRequestSchema.parse({
        projectId: UUID,
        name: 'Synthetic successor scheme',
        codes: [{ ...code, countsAsGap: true, requiresExternalAcceptance: true }],
      }),
    ).toMatchObject({
      description: null,
      activate: true,
      codes: [
        {
          requiresRationale: true,
          requiresEvidence: false,
          countsAsGap: true,
          requiresExternalAcceptance: true,
          isTerminal: false,
        },
      ],
    });
  });

  it('rejects duplicate code identities and incoherent gap semantics at scheme creation', () => {
    const request = {
      projectId: UUID,
      name: 'Synthetic scheme',
      codes: [code],
    };

    expect(
      TailoringSchemeCreateRequestSchema.safeParse({
        ...request,
        codes: [code, { ...code, label: 'Duplicated identity' }],
      }).success,
    ).toBe(false);
    expect(
      TailoringSchemeCreateRequestSchema.safeParse({
        ...request,
        codes: [{ ...code, countsAsGap: true, requiresRationale: false }],
      }).success,
    ).toBe(false);
    expect(
      TailoringSchemeCreateRequestSchema.safeParse({
        ...request,
        codes: [{ ...code, requiresExternalAcceptance: true }],
      }).success,
    ).toBe(false);
  });

  it('preserves an explicit complete code definition in the administration view', () => {
    const parsed = TailoringSchemeAdministrationSchema.parse({
      id: UUID,
      projectId: UUID,
      name: 'Synthetic scheme',
      description: null,
      isActive: true,
      createdAt: '2026-08-03T00:00:00.000Z',
      codes: [
        {
          ...code,
          requiresRationale: true,
          requiresEvidence: true,
          countsAsGap: true,
          requiresExternalAcceptance: true,
          isTerminal: true,
        },
      ],
    });

    expect(parsed.codes[0]).toMatchObject({
      requiresRationale: true,
      requiresEvidence: true,
      countsAsGap: true,
      requiresExternalAcceptance: true,
      isTerminal: true,
    });
  });
});

describe('T3: evidence stays bound to one immutable assessment artifact pair', () => {
  it('accepts a compact evidence input and defaults its optional source label', () => {
    expect(
      TailoringEvidenceInputSchema.parse({
        artifactDocumentRevisionId: UUID,
        summary: 'Frozen inspection record 17 supports this adjudication.',
      }),
    ).toEqual({
      artifactDocumentRevisionId: UUID,
      summary: 'Frozen inspection record 17 supports this adjudication.',
      sourceLabel: null,
    });
  });

  it('keeps legacy evidence readable while refusing unsafe new artifact identities', () => {
    expect(
      TailoringEvidenceSummarySchema.parse({
        id: UUID,
        projectId: UUID,
        sourceRequirementId: UUID,
        summary: 'Legacy T2 summary remains readable in historic run snapshots.',
        sourceLabel: null,
      }),
    ).toMatchObject({ tailoringAssessmentId: null, artifactDocumentRevisionId: null });

    expect(
      TailoringEvidenceArtifactSchema.safeParse({
        id: UUID,
        documentNumber: 'QA-17',
        documentTitle: 'Inspection record',
        revisionLabel: 'A',
        contentHashAlgorithm: 'SHA-256',
        contentHashDigest: 'A'.repeat(64),
      }).success,
    ).toBe(false);
    expect(
      TailoringEvidenceInputSchema.safeParse({
        artifactDocumentRevisionId: UUID,
        summary: 'A record.',
        callerSuppliedHash: DIGEST,
      }).success,
    ).toBe(false);
  });

  it('accepts project-wide and requirement-specific scope claims without changing their scope', () => {
    expect(
      ProjectScopeClaimCreateRequestSchema.safeParse({
        projectId: UUID,
        sourceRequirementId: null,
        statement: 'This is a project-wide scope fact.',
        sourceLabel: null,
      }).success,
    ).toBe(true);
    expect(
      ProjectScopeClaimCreateRequestSchema.safeParse({
        projectId: UUID,
        sourceRequirementId: UUID,
        statement: 'This fact is limited to the selected requirement.',
        sourceLabel: 'Scope baseline',
      }).success,
    ).toBe(true);
  });
});

describe('T3: gaps have explicit closure-action and closure contracts', () => {
  it('defaults a closure-action link type and optional external acceptance details', () => {
    expect(GapWorkItemCreateRequestSchema.parse({ projectId: UUID, workItemId: UUID })).toEqual({
      projectId: UUID,
      workItemId: UUID,
      linkType: 'CLOSURE_ACTION',
    });
    expect(
      GapCloseRequestSchema.parse({
        closureRationale: 'All linked closure actions are complete and verified.',
      }),
    ).toMatchObject({ externalAcceptanceReference: null, externalAcceptedAt: null });
  });

  it('represents an open gap separately from its typed closure-action links', () => {
    const gap = GapSchema.parse({
      id: UUID,
      organizationId: UUID,
      projectId: UUID,
      sourceRequirementId: UUID,
      tailoringAssessmentId: UUID,
      condition: 'A human assessment identified an unresolved condition.',
      requiresExternalAcceptance: true,
      state: 'OPEN',
      supersedesGapId: null,
      supersededAt: null,
      closedAt: null,
      closedByPersonId: null,
      closureRationale: null,
      externalAcceptanceReference: null,
      externalAcceptedAt: null,
      createdAt: '2026-08-03T00:00:00.000Z',
    });

    expect(gap.closureActions).toEqual([]);
    expect(GapSchema.safeParse({ ...gap, inferredFromModel: true }).success).toBe(false);
  });
});

describe('T2: assistant contracts remain advisory and structured', () => {
  const proposal = {
    proposedApplicability: 'APPLICABLE',
    proposedTailoringCodeId: 'SCHEME-LOCAL-CODE',
    proposedRationale: 'The source wording is applicable to the stated project scope.',
    identifiedEvidenceNeeds: ['Verify the implementation record.'],
    possibleGap: null,
    proposedClosureAction: null,
    citedSupportingSourceText: ['The source wording'],
    assumptions: ['The selected project scope is current.'],
    uncertainty: 'A human adjudicator must decide the authoritative assessment.',
    confidence: 0.875,
  };

  it('requires a complete strict proposal and never embeds authority in confidence', () => {
    expect(TailoringAssistantProposalSchema.safeParse(proposal).success).toBe(true);
    expect(
      TailoringAssistantProposalSchema.safeParse({
        ...proposal,
        proposedApplicability: 'NOT_APPLICABLE',
        proposedRationale: 'The human must review the documented non-applicability basis.',
      }).success,
    ).toBe(true);
    expect(
      TailoringAssistantProposalSchema.safeParse({
        ...proposal,
        proposedApplicability: 'NOT_APPLICABLE',
        proposedRationale: null,
      }).success,
    ).toBe(false);
    expect(
      TailoringAssistantProposalSchema.safeParse({ ...proposal, autoAccept: true }).success,
    ).toBe(false);
    expect(
      TailoringAssistantProposalSchema.safeParse({ ...proposal, confidence: 0.8755 }).success,
    ).toBe(false);
  });

  it('constructs the redacted run schema after applying terminal-state validation', () => {
    // Zod 4 cannot call .omit() on an object that has already received a
    // refinement. Importing this schema is therefore the regression boundary:
    // a future refactor must redact from the base object before refining.
    expect(AssistantRunSummarySchema.safeParse({}).success).toBe(false);
  });

  it('keeps the active matrix scheme optional for API compatibility', () => {
    expect(MatrixRowSchema.shape.activeTailoringScheme.parse(undefined)).toBeNull();
  });

  it('accepts only selectors and optional human text at the assistant boundary', () => {
    const request = {
      projectId: UUID,
      requirementSetId: UUID,
      sourceRequirementId: UUID,
      humanQuestion: null,
      additionalContext: null,
      retryOfAssistantRunId: null,
    };

    expect(TailoringAssistantRequestSchema.safeParse(request).success).toBe(true);
    expect(
      TailoringAssistantRequestSchema.safeParse({
        ...request,
        verbatimText: 'A browser may not submit source text to the model.',
      }).success,
    ).toBe(false);
  });

  it('accept/edit/reject are explicit human choices with no confidence field', () => {
    const accepted = AssistantDispositionRequestSchema.parse({ action: 'ACCEPT' });
    const edited = AssistantDispositionRequestSchema.parse({
      action: 'EDIT_AND_ACCEPT',
      assessment: {
        applicability: 'NOT_APPLICABLE',
        code: null,
        rationale: 'The human supplied a different, documented scope judgement.',
      },
      applicabilityRequestId: UUID,
      evidence: [
        {
          artifactDocumentRevisionId: UUID,
          summary: 'The human selected a frozen artifact, not model-provided text.',
        },
      ],
    });

    if (accepted.action !== 'ACCEPT' || edited.action !== 'EDIT_AND_ACCEPT') {
      throw new Error('The discriminated disposition fixture unexpectedly changed action.');
    }

    expect(accepted.evidence).toEqual([]);
    expect(edited.evidence).toEqual([
      {
        artifactDocumentRevisionId: UUID,
        summary: 'The human selected a frozen artifact, not model-provided text.',
        sourceLabel: null,
      },
    ]);
    expect(
      AssistantDispositionRequestSchema.safeParse({ action: 'REJECT', confidence: 1 }).success,
    ).toBe(false);
    expect(
      AssistantDispositionRequestSchema.safeParse({
        action: 'EDIT_AND_ACCEPT',
        assessment: {
          applicability: 'NOT_APPLICABLE',
          code: null,
          rationale: 'An N/A edit must name its approved request.',
        },
      }).success,
    ).toBe(false);
    expect(
      AssistantDispositionRequestSchema.safeParse({
        action: 'EDIT_AND_ACCEPT',
        assessment: {
          applicability: 'APPLICABLE',
          code: null,
          rationale: null,
        },
      }).success,
    ).toBe(true);
    expect(
      AssistantDispositionRequestSchema.safeParse({
        action: 'REJECT',
        rejectionReason: 'The proposal is not supported by the immutable source.',
        evidence: [],
      }).success,
    ).toBe(false);
  });
});

describe('T2: an assistant run states exactly one truthful terminal outcome', () => {
  const RUN = '0190f000-0000-7000-8000-000000000021';
  const PROPOSAL_ID = '0190f000-0000-7000-8000-000000000022';
  const DISPOSITION_ID = '0190f000-0000-7000-8000-000000000023';
  const ASSESSMENT_ID = '0190f000-0000-7000-8000-000000000024';
  const REQUIREMENT = '0190f000-0000-7000-8000-000000000025';
  const SCHEME = '0190f000-0000-7000-8000-000000000026';

  function assistantInput(overrides: Record<string, unknown> = {}) {
    return {
      organizationId: UUID,
      programId: UUID,
      projectId: UUID,
      requirementSetId: UUID,
      sourceRequirementId: REQUIREMENT,
      requirement: {
        id: REQUIREMENT,
        organizationId: UUID,
        documentRevisionId: UUID,
        sourceTag: '4.2.1',
        verbatimText: 'The coating shall be applied to the substrate.',
        sourceModality: 'shall',
        locator: { page: 4, section: '4.2.1', additional: {} },
        parentId: null,
        ordinal: 0,
        provenance: 'STRUCTURED_IMPORT',
        createdAt: '2026-08-02T00:00:00.000Z',
      },
      currentAssessment: null,
      tailoringScheme: {
        id: SCHEME,
        projectId: UUID,
        name: 'Project scheme',
        description: null,
        codes: [{ id: 'APPLY', label: 'Apply', definition: 'Apply the source text as written.' }],
      },
      scopeClaims: [],
      evidenceSummaries: [],
      humanQuestion: null,
      additionalContext: null,
      ...overrides,
    };
  }

  const proposal = {
    proposedApplicability: 'APPLICABLE',
    proposedTailoringCodeId: 'APPLY',
    proposedRationale: 'The source wording applies to the declared project scope.',
    identifiedEvidenceNeeds: ['Implementation evidence for the coating process.'],
    possibleGap: null,
    proposedClosureAction: null,
    citedSupportingSourceText: ['The coating shall be applied'],
    assumptions: ['The declared scope is current.'],
    uncertainty: 'A human adjudicator decides the authoritative assessment.',
    confidence: 0.5,
  };

  const failure = {
    code: 'MODEL_TIMEOUT',
    message: 'The tailoring assistant timed out.',
    occurredAt: '2026-08-03T00:00:00.000Z',
  };

  const disposition = {
    id: DISPOSITION_ID,
    assistantRunId: RUN,
    assistantProposalId: PROPOSAL_ID,
    action: 'ACCEPT',
    actorPersonId: UUID,
    actorSessionId: null,
    assessmentId: ASSESSMENT_ID,
    rejectionReason: null,
    occurredAt: '2026-08-03T00:00:00.000Z',
  };

  function run(overrides: Record<string, unknown> = {}) {
    return {
      id: RUN,
      organizationId: UUID,
      programId: UUID,
      projectId: UUID,
      requirementSetId: UUID,
      sourceRequirementId: REQUIREMENT,
      tailoringSchemeId: SCHEME,
      retryOfAssistantRunId: null,
      actorPersonId: UUID,
      actorSessionId: null,
      model: 'gpt-5.6-terra',
      reasoningLevel: 'high',
      promptTemplateVersion: 'tailoring-assist/v1',
      inputSnapshot: assistantInput(),
      inputSha256: 'a'.repeat(64),
      requestedAt: '2026-08-03T00:00:00.000Z',
      status: 'PENDING',
      proposal: null,
      failure: null,
      disposition: null,
      ...overrides,
    };
  }

  it('accepts the three honest run shapes', () => {
    expect(AssistantRunSchema.safeParse(run()).success).toBe(true);
    expect(AssistantRunSchema.safeParse(run({ status: 'PROPOSED', proposal })).success).toBe(true);
    expect(AssistantRunSchema.safeParse(run({ status: 'FAILED', failure })).success).toBe(true);
  });

  it('refuses a pending run that already carries a result', () => {
    expect(AssistantRunSchema.safeParse(run({ proposal })).success).toBe(false);
    expect(AssistantRunSchema.safeParse(run({ failure })).success).toBe(false);
  });

  it('refuses a proposed run without its proposal, or with a failure beside it', () => {
    expect(AssistantRunSchema.safeParse(run({ status: 'PROPOSED' })).success).toBe(false);
    expect(
      AssistantRunSchema.safeParse(run({ status: 'PROPOSED', proposal, failure })).success,
    ).toBe(false);
  });

  it('refuses a failed run without its failure, or with a proposal beside it', () => {
    expect(AssistantRunSchema.safeParse(run({ status: 'FAILED' })).success).toBe(false);
    expect(AssistantRunSchema.safeParse(run({ status: 'FAILED', failure, proposal })).success).toBe(
      false,
    );
  });

  it('lets only a proposal receive a human disposition', () => {
    expect(
      AssistantRunSchema.safeParse(run({ status: 'PROPOSED', proposal, disposition })).success,
    ).toBe(true);
    expect(
      AssistantRunSchema.safeParse(run({ status: 'FAILED', failure, disposition })).success,
    ).toBe(false);
  });

  it('applies the same terminal-state truth to the redacted summary', () => {
    const { inputSnapshot, inputSha256, ...summary } = run({ status: 'PROPOSED', proposal });
    void inputSnapshot;
    void inputSha256;

    expect(AssistantRunSummarySchema.safeParse(summary).success).toBe(true);
    expect(AssistantRunSummarySchema.safeParse({ ...summary, status: 'PENDING' }).success).toBe(
      false,
    );
    // The private input snapshot may never leak through the summary shape.
    expect(
      AssistantRunSummarySchema.safeParse({ ...summary, inputSnapshot: assistantInput() }).success,
    ).toBe(false);
  });

  it('requires the input snapshot to be about the requirement the run names', () => {
    expect(TailoringAssistantInputSchema.safeParse(assistantInput()).success).toBe(true);

    const mismatched = TailoringAssistantInputSchema.safeParse(
      assistantInput({ sourceRequirementId: UUID }),
    );
    expect(mismatched.success).toBe(false);
    if (!mismatched.success) {
      expect(mismatched.error.issues[0]?.path).toEqual(['requirement']);
    }
  });
});
