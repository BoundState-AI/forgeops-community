// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  answerAdjudicationAdvisor: vi.fn(),
  askAdjudicationAdvisor: vi.fn(),
  confirmAdjudicationActionWorkItem: vi.fn(),
  createAdjudicationSession: vi.fn(),
  recordAdjudicationJudgments: vi.fn(),
  recordAdjudicationSessionClaim: vi.fn(),
  retryAdjudicationAdvisorProposal: vi.fn(),
  revalidatePath: vi.fn(),
  requireSessionToken: vi.fn(),
}));

vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock('server-only', () => ({}));
vi.mock('../../../../../lib/session', () => ({ requireSessionToken: mocks.requireSessionToken }));
vi.mock('../../../../../lib/adjudication-api', async () => {
  const actual = await vi.importActual('../../../../../lib/adjudication-api');

  return {
    ...actual,
    answerAdjudicationAdvisor: mocks.answerAdjudicationAdvisor,
    askAdjudicationAdvisor: mocks.askAdjudicationAdvisor,
    confirmAdjudicationActionWorkItem: mocks.confirmAdjudicationActionWorkItem,
    createAdjudicationSession: mocks.createAdjudicationSession,
    recordAdjudicationJudgments: mocks.recordAdjudicationJudgments,
    recordAdjudicationSessionClaim: mocks.recordAdjudicationSessionClaim,
    retryAdjudicationAdvisorProposal: mocks.retryAdjudicationAdvisorProposal,
  };
});

import { ForgeOpsApiError } from '../../../../../lib/forgeops-api';
import {
  answerAdjudicationAdvisorAction,
  askAdjudicationAdvisorAction,
  confirmActionWorkItemLinkAction,
  recordHumanJudgmentsAction,
  recordSessionClaimAction,
  retryAdjudicationAdvisorProposalAction,
  startAdjudicationSessionAction,
} from './actions';

const projectId = '0190f000-0000-7000-8000-000000000101';
const requirementSetId = '0190f000-0000-7000-8000-000000000102';
const sourceRequirementId = '0190f000-0000-7000-8000-000000000103';
const sessionId = '0190f000-0000-7000-8000-000000000104';
const questionTurnId = '0190f000-0000-7000-8000-000000000105';
const proposalTurnId = '0190f000-0000-7000-8000-000000000106';
const scopeBasisClaimId = '0190f000-0000-7000-8000-000000000107';
const actionId = '0190f000-0000-7000-8000-000000000108';
const workItemId = '0190f000-0000-7000-8000-000000000109';

function startForm(overrides: Record<string, string> = {}): FormData {
  const form = new FormData();
  form.set('projectId', projectId);
  form.set('requirementSetId', requirementSetId);
  form.set('sourceRequirementId', sourceRequirementId);

  for (const [key, value] of Object.entries(overrides)) {
    form.set(key, value);
  }

  return form;
}

function askForm(overrides: Record<string, string> = {}): FormData {
  const form = new FormData();
  form.set('projectId', projectId);
  form.set('sessionId', sessionId);
  form.set('sourceRequirementId', sourceRequirementId);
  form.set('humanQuestion', 'Which approved claim should control this decision?');
  form.set('additionalContext', 'The program baseline is still under review.');

  for (const [key, value] of Object.entries(overrides)) {
    form.set(key, value);
  }

  return form;
}

function answerForm(overrides: Record<string, string> = {}): FormData {
  const form = new FormData();
  form.set('projectId', projectId);
  form.set('sessionId', sessionId);
  form.set('advisorQuestionTurnId', questionTurnId);
  form.set('answer', '  Exact leading space\nAnd trailing space  ');

  for (const [key, value] of Object.entries(overrides)) {
    form.set(key, value);
  }

  return form;
}

function claimForm(overrides: Record<string, string> = {}): FormData {
  const form = new FormData();
  form.set('projectId', projectId);
  form.set('sessionId', sessionId);
  form.set('sourceRequirementId', sourceRequirementId);
  form.set('kind', 'SCOPE_BASIS');
  form.set('statement', 'The selected deployment is outside the approved contractual scope.');
  form.set('sourceLabel', 'Approved program scope');
  form.set('confidence', 'CONFIRMED');

  for (const [key, value] of Object.entries(overrides)) {
    form.set(key, value);
  }

  return form;
}

function judgmentForm(overrides: Record<string, string> = {}): FormData {
  const form = new FormData();
  form.set('projectId', projectId);
  form.set('sessionId', sessionId);
  form.set('sourceRequirementId', sourceRequirementId);
  form.set('advisorProposalTurnId', proposalTurnId);
  form.set('tailoringSchemeId', '0190f000-0000-7000-8000-000000000110');
  form.set('expectedContractDispositionJudgmentId', '');
  form.set('expectedExecutionReadinessJudgmentId', '');
  form.set('expectedResponsibilityAuthorityJudgmentId', '');
  form.set('applicability', 'NOT_APPLICABLE');
  form.set('tailoringCodeId', '');
  form.set('contractRationale', 'The approved scope basis excludes the selected deployment.');
  form.set('scopeBasisSessionClaimId', scopeBasisClaimId);
  form.set('implementationFact', 'NOT_REQUIRED');
  form.set('verificationFact', 'NOT_REQUIRED');
  form.set('evidenceFact', 'NOT_REQUIRED');
  form.set('lifecycleTriggerDescription', '');
  form.set('lifecycleTriggerExpectedAt', '');
  form.set('lifecycleTriggerSourceSessionClaimId', '');
  form.set('externalDependency', '');
  form.set('obligatedActor', 'Quality lead');
  form.set('performingOrganization', 'ForgeOps quality');
  form.set('decisionAuthority', 'Program manager');
  form.set('supportingOrganization', '');
  form.set('responsibilityExternalDependency', '');
  form.set('responsibilityConfidence', 'CONFIRMED');

  for (const [key, value] of Object.entries(overrides)) {
    form.set(key, value);
  }

  return form;
}

function confirmationForm(overrides: Record<string, string> = {}): FormData {
  const form = new FormData();
  form.set('projectId', projectId);
  form.set('sessionId', sessionId);
  form.set('actionRecordId', actionId);
  form.set('workItemId', workItemId);

  for (const [key, value] of Object.entries(overrides)) {
    form.set(key, value);
  }

  return form;
}

describe('adjudication-session server actions', () => {
  beforeEach(() => {
    mocks.answerAdjudicationAdvisor.mockReset();
    mocks.askAdjudicationAdvisor.mockReset();
    mocks.confirmAdjudicationActionWorkItem.mockReset();
    mocks.createAdjudicationSession.mockReset();
    mocks.recordAdjudicationJudgments.mockReset();
    mocks.recordAdjudicationSessionClaim.mockReset();
    mocks.retryAdjudicationAdvisorProposal.mockReset();
    mocks.revalidatePath.mockReset();
    mocks.requireSessionToken.mockReset();
    mocks.requireSessionToken.mockResolvedValue('synthetic-session');
  });

  it('creates a session from source selectors only and preserves its returned session link', async () => {
    mocks.createAdjudicationSession.mockResolvedValue({ id: sessionId });

    await expect(startAdjudicationSessionAction({}, startForm())).resolves.toEqual({
      createdSessionId: sessionId,
    });

    expect(mocks.createAdjudicationSession).toHaveBeenCalledWith('synthetic-session', {
      projectId,
      engagementPackRevisionId: null,
      requirementSetId,
      sourceRequirementId,
      sourceRequirementIds: [sourceRequirementId],
    });
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it('sends optional context, not copied source text or an authority assertion, to the advisor', async () => {
    mocks.askAdjudicationAdvisor.mockResolvedValue(undefined);

    await expect(askAdjudicationAdvisorAction({}, askForm())).resolves.toEqual({ asked: true });

    expect(mocks.askAdjudicationAdvisor).toHaveBeenCalledWith('synthetic-session', {
      projectId,
      adjudicationSessionId: sessionId,
      sourceRequirementId,
      humanQuestion: 'Which approved claim should control this decision?',
      additionalContext: 'The program baseline is still under review.',
      retryOfAssistantRunId: null,
    });
  });

  it('records a compact immutable human claim with only controlled request fields', async () => {
    mocks.recordAdjudicationSessionClaim.mockResolvedValue({ id: scopeBasisClaimId });

    await expect(recordSessionClaimAction({}, claimForm())).resolves.toEqual({ recorded: true });

    expect(mocks.recordAdjudicationSessionClaim).toHaveBeenCalledWith('synthetic-session', {
      projectId,
      adjudicationSessionId: sessionId,
      sourceRequirementId,
      kind: 'SCOPE_BASIS',
      statement: 'The selected deployment is outside the approved contractual scope.',
      structuredValue: {},
      sourceLabel: 'Approved program scope',
      sourceDocumentRevisionId: null,
      evidenceDocumentRevisionId: null,
      confidence: 'CONFIRMED',
      ownerPersonId: null,
      effectiveAt: null,
    });
    expect(mocks.revalidatePath).toHaveBeenCalledWith(
      `/projects/${projectId}/adjudication-sessions/${sessionId}`,
    );
  });

  it('preserves the human answer exactly, including leading and trailing whitespace', async () => {
    mocks.answerAdjudicationAdvisor.mockResolvedValue(undefined);

    await expect(answerAdjudicationAdvisorAction({}, answerForm())).resolves.toEqual({
      answered: true,
    });

    expect(mocks.answerAdjudicationAdvisor).toHaveBeenCalledWith('synthetic-session', {
      projectId,
      adjudicationSessionId: sessionId,
      advisorQuestionTurnId: questionTurnId,
      answer: '  Exact leading space\nAnd trailing space  ',
      additionalContext: null,
      retryOfAssistantRunId: null,
    });
  });

  it('rejects a blank-only answer without calling the API and keeps the entered text', async () => {
    const result = await answerAdjudicationAdvisorAction({}, answerForm({ answer: '  \n  ' }));

    expect(result).toEqual({
      error: 'Provide a non-empty answer of no more than 12,000 characters.',
      submittedAnswerText: '  \n  ',
    });
    expect(mocks.answerAdjudicationAdvisor).not.toHaveBeenCalled();
  });

  it('retries a failed proposal from its immutable answer snapshot without a second answer command', async () => {
    mocks.retryAdjudicationAdvisorProposal.mockResolvedValue(undefined);
    const form = new FormData();
    form.set('projectId', projectId);
    form.set('sessionId', sessionId);
    form.set('retryOfAssistantRunId', '0190f000-0000-7000-8000-000000000111');

    await expect(retryAdjudicationAdvisorProposalAction({}, form)).resolves.toEqual({
      retried: true,
    });

    expect(mocks.retryAdjudicationAdvisorProposal).toHaveBeenCalledWith('synthetic-session', {
      projectId,
      adjudicationSessionId: sessionId,
      retryOfAssistantRunId: '0190f000-0000-7000-8000-000000000111',
    });
    expect(mocks.answerAdjudicationAdvisor).not.toHaveBeenCalled();
  });

  it('records independent human facts; model confidence is not a submitted authority field', async () => {
    mocks.recordAdjudicationJudgments.mockResolvedValue(undefined);

    await expect(recordHumanJudgmentsAction({}, judgmentForm())).resolves.toEqual({
      accepted: true,
    });

    expect(mocks.recordAdjudicationJudgments).toHaveBeenCalledWith('synthetic-session', {
      projectId,
      adjudicationSessionId: sessionId,
      sourceRequirementId,
      advisorProposalTurnId: proposalTurnId,
      expectedCurrentJudgmentIds: {
        contractDisposition: null,
        executionReadiness: null,
        responsibilityAuthority: null,
      },
      contractDisposition: {
        applicability: 'NOT_APPLICABLE',
        tailoringSchemeId: '0190f000-0000-7000-8000-000000000110',
        tailoringCodeId: null,
        rationale: 'The approved scope basis excludes the selected deployment.',
        scopeBasisSessionClaimId: scopeBasisClaimId,
        evidenceDocumentRevisionIds: [],
      },
      executionReadiness: {
        implementationFact: 'NOT_REQUIRED',
        verificationFact: 'NOT_REQUIRED',
        evidenceFact: 'NOT_REQUIRED',
        lifecycleTrigger: null,
        openActionRecordIds: [],
        externalDependency: null,
        basisSessionClaimIds: [],
      },
      responsibilityAuthority: {
        obligatedActor: 'Quality lead',
        performingOrganization: 'ForgeOps quality',
        decisionAuthority: 'Program manager',
        supportingOrganization: null,
        externalDependency: null,
        confidence: 'CONFIRMED',
        basisSessionClaimIds: [],
      },
    });
    expect(mocks.recordAdjudicationJudgments.mock.calls[0]?.[1]).not.toHaveProperty(
      'advisorConfidence',
    );
  });

  it('carries the complete human-reviewed proposal fields, including linked evidence and lifecycle facts', async () => {
    mocks.recordAdjudicationJudgments.mockResolvedValue(undefined);
    const form = judgmentForm({
      lifecycleTriggerDescription: 'Review after the control owner approves the baseline.',
      lifecycleTriggerExpectedAt: '2026-08-07T16:00:00.000Z',
      lifecycleTriggerSourceSessionClaimId: '0190f000-0000-7000-8000-000000000112',
      externalDependency: 'Waiting on the external supplier baseline.',
      responsibilityExternalDependency: 'Authority depends on customer sign-off.',
    });
    form.append('evidenceDocumentRevisionIds', '0190f000-0000-7000-8000-000000000113');
    form.append('openActionRecordIds', actionId);
    form.append('readinessBasisSessionClaimIds', scopeBasisClaimId);
    form.append('responsibilityBasisSessionClaimIds', '0190f000-0000-7000-8000-000000000114');

    await expect(recordHumanJudgmentsAction({}, form)).resolves.toEqual({ accepted: true });

    expect(mocks.recordAdjudicationJudgments).toHaveBeenCalledWith(
      'synthetic-session',
      expect.objectContaining({
        contractDisposition: expect.objectContaining({
          evidenceDocumentRevisionIds: ['0190f000-0000-7000-8000-000000000113'],
        }),
        executionReadiness: {
          implementationFact: 'NOT_REQUIRED',
          verificationFact: 'NOT_REQUIRED',
          evidenceFact: 'NOT_REQUIRED',
          lifecycleTrigger: {
            description: 'Review after the control owner approves the baseline.',
            expectedAt: '2026-08-07T16:00:00.000Z',
            sourceSessionClaimId: '0190f000-0000-7000-8000-000000000112',
          },
          openActionRecordIds: [actionId],
          externalDependency: 'Waiting on the external supplier baseline.',
          basisSessionClaimIds: [scopeBasisClaimId],
        },
        responsibilityAuthority: expect.objectContaining({
          externalDependency: 'Authority depends on customer sign-off.',
          basisSessionClaimIds: ['0190f000-0000-7000-8000-000000000114'],
        }),
      }),
    );
  });

  it('refuses a not-applicable judgment without an approved scope-basis selector', async () => {
    const result = await recordHumanJudgmentsAction(
      {},
      judgmentForm({ scopeBasisSessionClaimId: '' }),
    );

    expect(result).toMatchObject({
      error: 'A not-applicable judgment must cite an approved scope-basis claim.',
    });
    expect(mocks.recordAdjudicationJudgments).not.toHaveBeenCalled();
  });

  it('confirms an action only by linking an existing WorkItem', async () => {
    mocks.confirmAdjudicationActionWorkItem.mockResolvedValue(undefined);

    await expect(confirmActionWorkItemLinkAction({}, confirmationForm())).resolves.toEqual({
      confirmed: true,
    });

    expect(mocks.confirmAdjudicationActionWorkItem).toHaveBeenCalledWith('synthetic-session', {
      projectId,
      adjudicationSessionId: sessionId,
      actionRecordId: actionId,
      workItemId,
    });
  });

  it('returns a visible authorization failure without claiming that a judgment was recorded', async () => {
    mocks.recordAdjudicationJudgments.mockRejectedValue(
      new ForgeOpsApiError(403, 'Only an adjudicator may record judgments.', 'FORBIDDEN'),
    );

    await expect(recordHumanJudgmentsAction({}, judgmentForm())).resolves.toMatchObject({
      error: 'Only an adjudicator may record judgments.',
    });
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it('retains every multi-select choice after a rejected human judgment submission', async () => {
    mocks.recordAdjudicationJudgments.mockRejectedValue(
      new ForgeOpsApiError(409, 'The current judgment changed.', 'VERSION_CONFLICT'),
    );
    const form = judgmentForm();
    form.append('evidenceDocumentRevisionIds', '0190f000-0000-7000-8000-000000000113');
    form.append('openActionRecordIds', actionId);
    form.append('readinessBasisSessionClaimIds', scopeBasisClaimId);
    form.append('responsibilityBasisSessionClaimIds', '0190f000-0000-7000-8000-000000000114');

    await expect(recordHumanJudgmentsAction({}, form)).resolves.toMatchObject({
      error: 'The current judgment changed.',
      submitted: {
        evidenceDocumentRevisionIds: ['0190f000-0000-7000-8000-000000000113'],
        openActionRecordIds: [actionId],
        readinessBasisSessionClaimIds: [scopeBasisClaimId],
        responsibilityBasisSessionClaimIds: ['0190f000-0000-7000-8000-000000000114'],
      },
    });
  });
});
