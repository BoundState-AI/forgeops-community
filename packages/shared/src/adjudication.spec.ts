// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import {
  ActionRecordConfirmWorkItemRequestSchema,
  AdjudicationAdvisorAnswerRequestSchema,
  AdjudicationAdvisorProposalOutputSchema,
  AdjudicationAdvisorQuestionInputSchema,
  AdjudicationAdvisorRunSummarySchema,
  AdjudicationJudgmentAcceptRequestSchema,
  AdjudicationSessionCreateRequestSchema,
  EngagementPackRevisionConfigurationSchema,
  ProposedActionRecordSchema,
  selectEngagementPackReadinessMapping,
  type AdjudicationAdvisorProposalOutput,
} from './adjudication';

const IDS = [
  '0190f000-0000-7000-8000-000000000001',
  '0190f000-0000-7000-8000-000000000002',
  '0190f000-0000-7000-8000-000000000003',
  '0190f000-0000-7000-8000-000000000004',
  '0190f000-0000-7000-8000-000000000005',
  '0190f000-0000-7000-8000-000000000006',
  '0190f000-0000-7000-8000-000000000007',
  '0190f000-0000-7000-8000-000000000008',
  '0190f000-0000-7000-8000-000000000009',
  '0190f000-0000-7000-8000-000000000010',
] as const;

const [
  ORGANIZATION_ID,
  PROGRAM_ID,
  PROJECT_ID,
  SESSION_ID,
  REQUIREMENT_SET_ID,
  REQUIREMENT_ID,
  PACK_ID,
  PACK_REVISION_ID,
  SCHEME_ID,
  DOCUMENT_REVISION_ID,
] = IDS;
const AT = '2026-08-07T12:00:00.000Z';

function proposal(): AdjudicationAdvisorProposalOutput {
  return {
    authoritative: false,
    renderedMessage: 'The requirement is applicable, subject to the stated assumptions.',
    proposedContractDisposition: {
      applicability: 'APPLICABLE',
      tailoringSchemeId: SCHEME_ID,
      tailoringCodeId: 'APPLY',
      rationale: 'The synthetic project has this interface.',
      scopeBasisSessionClaimId: null,
      evidenceDocumentRevisionIds: [],
    },
    proposedExecutionReadiness: {
      implementationFact: 'IN_PROGRESS',
      verificationFact: 'PLANNED',
      evidenceFact: 'NOT_COLLECTED',
      lifecycleTrigger: null,
      openActionRecordIds: [],
      externalDependency: null,
      basisSessionClaimIds: [],
    },
    proposedResponsibilityAuthority: {
      obligatedActor: 'Project engineering',
      performingOrganization: 'Synthetic delivery organization',
      decisionAuthority: 'Synthetic quality authority',
      supportingOrganization: null,
      externalDependency: null,
      confidence: 'ASSUMED',
      basisSessionClaimIds: [],
    },
    proposedWorkPackage: {
      title: 'Resolve synthetic verification evidence',
      objective: 'Establish the human-reviewed basis for this synthetic requirement.',
      ownerOrganization: 'Synthetic delivery organization',
      responsibleRole: 'Synthetic quality authority',
      affectedSourceRequirementIds: [REQUIREMENT_ID],
      dependencyDescription: null,
      deliverable: 'A reviewed synthetic verification record.',
      evidenceExpectation: 'The released synthetic verification record.',
      exitCriteria: 'A human has accepted the required facts.',
      gateOrApprovalPoint: null,
      authoritative: false,
    },
    proposedActions: [
      {
        workPackageId: null,
        sourceRequirementId: REQUIREMENT_ID,
        title: 'Collect synthetic verification evidence',
        description: 'Collect the evidence needed for a human review.',
        ownerOrganization: 'Synthetic delivery organization',
        responsibleRole: 'Synthetic quality authority',
        responsiblePersonId: null,
        priority: null,
        dueAt: null,
        lifecycleTrigger: null,
        deliverable: 'A reviewed synthetic verification record.',
        objectiveExitCriteria: 'Evidence is ready for human review.',
        evidenceExpectation: 'The released synthetic verification record.',
        approvalAuthority: null,
        dependencyDescription: null,
        authoritative: false,
      },
    ],
    identifiedEvidenceNeeds: ['A released synthetic verification record.'],
    possibleGap: 'Synthetic verification evidence has not been linked.',
    proposedClosureAction: 'Link the released synthetic verification evidence for review.',
    citedSupportingSourceText: [
      {
        sourceKind: 'REQUIREMENT',
        sourceId: REQUIREMENT_ID,
        sourceTag: 'SYN-T2-003',
        locator: { page: 1, section: '3.0', additional: {} },
        quotedText: 'The synthetic interface shall retain its test record.',
      },
    ],
    assumptions: ['The synthetic interface remains in scope.'],
    uncertainty: 'No released verification record was supplied.',
    confidence: 0.5,
  };
}

function advisorContext() {
  return {
    organizationId: ORGANIZATION_ID,
    programId: PROGRAM_ID,
    projectId: PROJECT_ID,
    adjudicationSessionId: SESSION_ID,
    requirementSetId: REQUIREMENT_SET_ID,
    sourceRequirementId: REQUIREMENT_ID,
    engagementPackRevision: {
      id: PACK_REVISION_ID,
      organizationId: ORGANIZATION_ID,
      engagementPackId: PACK_ID,
      revision: 1,
      configuration: {
        tailoringSchemeId: SCHEME_ID,
        sourceRequirementIds: [REQUIREMENT_ID],
        terminology: { disposition: 'Disposition' },
        readinessMappings: [
          {
            id: 'ready',
            label: 'Ready',
            definition: 'Implementation, verification, and evidence are complete.',
            implementationFacts: ['IMPLEMENTED'],
            verificationFacts: ['VERIFIED'],
            evidenceFacts: ['ACCEPTED'],
            requiresLifecycleTrigger: false,
            requiresOpenAction: false,
          },
        ],
        responsibilityRoleNames: ['Synthetic quality authority'],
        outputTemplateId: null,
      },
      contentSha256: 'a'.repeat(64),
      supersedesEngagementPackRevisionId: null,
      createdByPersonId: ORGANIZATION_ID,
      createdAt: AT,
    },
    requirement: {
      id: REQUIREMENT_ID,
      organizationId: ORGANIZATION_ID,
      documentRevisionId: DOCUMENT_REVISION_ID,
      sourceTag: 'SYN-T2-003',
      verbatimText: '  The synthetic interface shall retain its test record.  ',
      sourceModality: 'shall',
      locator: { page: 1, section: '3.0', additional: {} },
      parentId: null,
      ordinal: 3,
      provenance: 'STRUCTURED_IMPORT',
      createdAt: AT,
    },
    currentAssessment: null,
    tailoringScheme: {
      id: SCHEME_ID,
      projectId: PROJECT_ID,
      name: 'Synthetic scheme',
      description: null,
      codes: [
        {
          id: 'APPLY',
          label: 'Applicable',
          definition: 'Applies without tailoring.',
          requiresRationale: true,
          requiresEvidence: false,
          countsAsGap: false,
          requiresExternalAcceptance: false,
          isTerminal: false,
        },
      ],
    },
    relevantClaims: [],
    linkedEvidenceSummaries: [],
  };
}

describe('Adjudication Session Phase 1 contracts', () => {
  it('preserves the exact human answer, including leading and trailing whitespace', () => {
    const answer = '  We retain the record after every synthetic test.  \n';
    const parsed = AdjudicationAdvisorAnswerRequestSchema.parse({
      projectId: PROJECT_ID,
      adjudicationSessionId: SESSION_ID,
      advisorQuestionTurnId: IDS[0],
      answer,
      additionalContext: null,
      retryOfAssistantRunId: null,
    });

    expect(parsed.answer).toBe(answer);
    expect(
      AdjudicationAdvisorAnswerRequestSchema.safeParse({
        projectId: PROJECT_ID,
        adjudicationSessionId: SESSION_ID,
        advisorQuestionTurnId: IDS[0],
        answer: '   ',
      }).success,
    ).toBe(false);
  });

  it('keeps exact immutable source wording in the server-built model input', () => {
    const parsed = AdjudicationAdvisorQuestionInputSchema.parse({
      ...advisorContext(),
      operation: 'ASK_FOCUSED_QUESTION',
      humanQuestion: null,
      additionalContext: null,
    });

    expect(parsed.requirement.verbatimText).toBe(
      '  The synthetic interface shall retain its test record.  ',
    );
    expect(parsed.tailoringScheme.codes.map((code) => code.id)).toEqual(['APPLY']);
  });

  it('accepts only structurally non-authoritative model proposals', () => {
    expect(AdjudicationAdvisorProposalOutputSchema.safeParse(proposal()).success).toBe(true);
    expect(
      AdjudicationAdvisorProposalOutputSchema.safeParse({ ...proposal(), authoritative: true })
        .success,
    ).toBe(false);
    expect(
      AdjudicationAdvisorProposalOutputSchema.safeParse({
        ...proposal(),
        proposedExecutionReadiness: {
          ...proposal().proposedExecutionReadiness,
          readinessLabel: 'Ready',
        },
      }).success,
    ).toBe(false);
  });

  it('requires a separate, project-scoped human accept command for all three judgments', () => {
    expect(
      AdjudicationJudgmentAcceptRequestSchema.safeParse({
        projectId: PROJECT_ID,
        adjudicationSessionId: SESSION_ID,
        sourceRequirementId: REQUIREMENT_ID,
        advisorProposalTurnId: IDS[0],
        expectedCurrentJudgmentIds: {
          contractDisposition: null,
          executionReadiness: null,
          responsibilityAuthority: null,
        },
        contractDisposition: proposal().proposedContractDisposition,
        executionReadiness: proposal().proposedExecutionReadiness,
        responsibilityAuthority: proposal().proposedResponsibilityAuthority,
      }).success,
    ).toBe(true);

    expect(
      AdjudicationJudgmentAcceptRequestSchema.safeParse({
        adjudicationSessionId: SESSION_ID,
        sourceRequirementId: REQUIREMENT_ID,
        advisorProposalTurnId: IDS[0],
        contractDisposition: proposal().proposedContractDisposition,
        executionReadiness: proposal().proposedExecutionReadiness,
        responsibilityAuthority: proposal().proposedResponsibilityAuthority,
      }).success,
    ).toBe(false);
  });

  it('lets the Phase 1 service select the configured engagement-pack revision', () => {
    const parsed = AdjudicationSessionCreateRequestSchema.parse({
      projectId: PROJECT_ID,
      requirementSetId: REQUIREMENT_SET_ID,
      sourceRequirementId: REQUIREMENT_ID,
    });

    expect(parsed.engagementPackRevisionId).toBeNull();
  });

  it('rejects multi-requirement creation until authoritative writes support every member', () => {
    const secondRequirementId = '0190d4d8-6f4f-7b7d-bc1d-3ab3b4c5d6e7';
    const parsed = AdjudicationSessionCreateRequestSchema.safeParse({
      projectId: PROJECT_ID,
      requirementSetId: REQUIREMENT_SET_ID,
      sourceRequirementIds: [REQUIREMENT_ID, secondRequirementId],
    });

    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues).toContainEqual(
        expect.objectContaining({
          path: ['sourceRequirementIds'],
          message: 'only one source requirement may be created per session',
        }),
      );
    }
  });

  it('derives exactly one controlled readiness mapping from immutable fact tuples', () => {
    const configuration = EngagementPackRevisionConfigurationSchema.parse(
      advisorContext().engagementPackRevision.configuration,
    );
    expect(
      selectEngagementPackReadinessMapping(configuration, {
        implementationFact: 'IMPLEMENTED',
        verificationFact: 'VERIFIED',
        evidenceFact: 'ACCEPTED',
      }),
    ).toMatchObject({ id: 'ready', label: 'Ready' });
    expect(
      selectEngagementPackReadinessMapping(configuration, proposal().proposedExecutionReadiness),
    ).toBeNull();

    expect(
      EngagementPackRevisionConfigurationSchema.safeParse({
        ...configuration,
        readinessMappings: [
          ...configuration.readinessMappings,
          {
            ...configuration.readinessMappings[0],
            id: 'overlapping-ready',
          },
        ],
      }).success,
    ).toBe(false);
  });

  it('keeps a model failure visible and bound to a failed run only', () => {
    const failedRun = {
      id: IDS[0],
      organizationId: ORGANIZATION_ID,
      projectId: PROJECT_ID,
      adjudicationSessionId: SESSION_ID,
      sourceRequirementId: REQUIREMENT_ID,
      operation: 'PROPOSE_AFTER_ANSWER',
      status: 'FAILED',
      retryOfAssistantRunId: null,
      model: 'gpt-5.6-terra',
      reasoningLevel: 'high',
      promptTemplateVersion: 'adjudication-phase1/v1',
      requestedAt: AT,
      failure: {
        code: 'MODEL_TIMEOUT',
        message: 'The advisor timed out before producing a response.',
        occurredAt: AT,
      },
    };

    expect(AdjudicationAdvisorRunSummarySchema.safeParse(failedRun).success).toBe(true);
    expect(
      AdjudicationAdvisorRunSummarySchema.safeParse({ ...failedRun, failure: null }).success,
    ).toBe(false);
    expect(
      AdjudicationAdvisorRunSummarySchema.safeParse({ ...failedRun, status: 'PROPOSED' }).success,
    ).toBe(false);
  });

  it('keeps model-proposed actions distinct from a human confirmation link', () => {
    const action = {
      authoritative: false,
      workPackageId: null,
      sourceRequirementId: REQUIREMENT_ID,
      title: 'Create synthetic test record',
      description: 'Record the synthetic verification outcome.',
      ownerOrganization: 'Synthetic delivery organization',
      responsibleRole: 'Project engineering',
      responsiblePersonId: null,
      priority: null,
      dueAt: null,
      lifecycleTrigger: null,
      deliverable: null,
      objectiveExitCriteria: 'A released record is linked.',
      evidenceExpectation: null,
      approvalAuthority: null,
      dependencyDescription: null,
    };

    expect(ProposedActionRecordSchema.safeParse(action).success).toBe(true);
    expect(ProposedActionRecordSchema.safeParse({ ...action, authoritative: true }).success).toBe(
      false,
    );
    expect(
      ActionRecordConfirmWorkItemRequestSchema.safeParse({
        projectId: PROJECT_ID,
        adjudicationSessionId: SESSION_ID,
        actionRecordId: IDS[0],
        workItemId: IDS[1],
      }).success,
    ).toBe(true);
  });
});
