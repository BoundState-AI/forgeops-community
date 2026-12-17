// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  approveTailoringApplicabilityRequest: vi.fn(),
  askTailoringAssistant: vi.fn(),
  captureTraceabilityReport: vi.fn(),
  closeTailoringGap: vi.fn(),
  createTailoringApplicabilityRequest: vi.fn(),
  freezeMatrixRevision: vi.fn(),
  linkGapClosureAction: vi.fn(),
  recordAssistantDisposition: vi.fn(),
  recordTailoringEvidence: vi.fn(),
  recordTailoringAssessment: vi.fn(),
  revalidatePath: vi.fn(),
  requireSessionToken: vi.fn(),
}));

vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock('server-only', () => ({}));
vi.mock('../../../../../lib/session', () => ({ requireSessionToken: mocks.requireSessionToken }));
vi.mock('../../../../../lib/forgeops-api', async () => {
  const actual = await vi.importActual('../../../../../lib/forgeops-api');

  return {
    ...actual,
    approveTailoringApplicabilityRequest: mocks.approveTailoringApplicabilityRequest,
    askTailoringAssistant: mocks.askTailoringAssistant,
    captureTraceabilityReport: mocks.captureTraceabilityReport,
    closeTailoringGap: mocks.closeTailoringGap,
    createTailoringApplicabilityRequest: mocks.createTailoringApplicabilityRequest,
    freezeMatrixRevision: mocks.freezeMatrixRevision,
    linkGapClosureAction: mocks.linkGapClosureAction,
    recordAssistantDisposition: mocks.recordAssistantDisposition,
    recordTailoringEvidence: mocks.recordTailoringEvidence,
    recordTailoringAssessment: mocks.recordTailoringAssessment,
  };
});

import { ForgeOpsApiError } from '../../../../../lib/forgeops-api';
import {
  approveApplicabilityRequestAction,
  askTailoringAssistantAction,
  captureTraceabilityReportAction,
  closeTailoringGapAction,
  createApplicabilityRequestAction,
  freezeMatrixRevisionAction,
  linkGapClosureActionAction,
  recordAssistantDispositionAction,
  recordTailoringEvidenceAction,
  recordTailoringAssessmentAction,
} from './actions';

const projectId = '0190f000-0000-7000-8000-000000000090';
const requirementSetId = '0190f000-0000-7000-8000-000000000091';
const sourceRequirementId = '0190f000-0000-7000-8000-000000000092';
const renderedPredecessorId = '0190f000-0000-7000-8000-000000000093';
const unseenWinnerId = '0190f000-0000-7000-8000-000000000094';
const assistantRunId = '0190f000-0000-7000-8000-000000000095';
const tailoringSchemeId = '0190f000-0000-7000-8000-000000000096';
const tailoringAssessmentId = '0190f000-0000-7000-8000-000000000097';
const applicabilityRequestId = '0190f000-0000-7000-8000-00000000009a';
const gapId = '0190f000-0000-7000-8000-000000000098';
const workItemId = '0190f000-0000-7000-8000-000000000099';
const artifactDocumentRevisionId = '0190f000-0000-7000-8000-0000000000a0';
const traceabilityReportId = '0190f000-0000-7000-8000-0000000000a1';

function assessmentForm(): FormData {
  const form = new FormData();
  form.set('projectId', projectId);
  form.set('requirementSetId', requirementSetId);
  form.set('sourceRequirementId', sourceRequirementId);
  form.set('applicability', 'APPLICABLE');
  form.set('tailoringSchemeId', tailoringSchemeId);
  form.set('code', 'TAILOR-01');
  form.set('rationale', 'The reviewed evidence supports this judgement.');
  form.set('supersedesAssessmentId', renderedPredecessorId);

  return form;
}

function assistantRequestForm(overrides: Record<string, string> = {}): FormData {
  const form = new FormData();
  form.set('projectId', projectId);
  form.set('requirementSetId', requirementSetId);
  form.set('sourceRequirementId', sourceRequirementId);
  form.set('humanQuestion', 'Does this requirement apply to the selected project?');
  form.set('additionalContext', 'The project uses the standard deployment configuration.');
  form.set('retryOfAssistantRunId', '');

  for (const [key, value] of Object.entries(overrides)) {
    form.set(key, value);
  }

  return form;
}

function assistantDispositionForm(overrides: Record<string, string> = {}): FormData {
  const form = new FormData();
  form.set('projectId', projectId);
  form.set('requirementSetId', requirementSetId);
  form.set('assistantRunId', assistantRunId);
  form.set('action', 'ACCEPT');
  form.set('applicability', 'APPLICABLE');
  form.set('code', 'TAILOR-01');
  form.set('rationale', 'The reviewed evidence supports this judgement.');
  form.set('rejectionReason', '');

  for (const [key, value] of Object.entries(overrides)) {
    form.set(key, value);
  }

  return form;
}

function evidenceForm(overrides: Record<string, string> = {}): FormData {
  const form = new FormData();
  form.set('projectId', projectId);
  form.set('requirementSetId', requirementSetId);
  form.set('tailoringAssessmentId', tailoringAssessmentId);
  form.set('evidenceArtifactDocumentRevisionId', artifactDocumentRevisionId);
  form.set('evidenceSummary', 'The released artifact establishes the project configuration.');
  form.set('evidenceSourceLabel', 'Configuration baseline A');

  for (const [key, value] of Object.entries(overrides)) {
    form.set(key, value);
  }

  return form;
}

function gapActionForm(overrides: Record<string, string> = {}): FormData {
  const form = new FormData();
  form.set('projectId', projectId);
  form.set('requirementSetId', requirementSetId);
  form.set('gapId', gapId);
  form.set('workItemId', workItemId);
  form.set(
    'closureRationale',
    'The typed closure action has been verified and the condition is resolved.',
  );
  form.set('externalAcceptanceReference', 'ACCEPT-42');
  form.set('externalAcceptedAt', '2026-08-03T17:30:00.000Z');

  for (const [key, value] of Object.entries(overrides)) {
    form.set(key, value);
  }

  return form;
}

function matrixRevisionForm(overrides: Record<string, string> = {}): FormData {
  const form = new FormData();
  form.set('projectId', projectId);
  form.set('requirementSetId', requirementSetId);

  for (const [key, value] of Object.entries(overrides)) {
    form.set(key, value);
  }

  return form;
}

describe('tailoring matrix server actions', () => {
  beforeEach(() => {
    mocks.approveTailoringApplicabilityRequest.mockReset();
    mocks.askTailoringAssistant.mockReset();
    mocks.captureTraceabilityReport.mockReset();
    mocks.closeTailoringGap.mockReset();
    mocks.createTailoringApplicabilityRequest.mockReset();
    mocks.freezeMatrixRevision.mockReset();
    mocks.linkGapClosureAction.mockReset();
    mocks.recordAssistantDisposition.mockReset();
    mocks.recordTailoringEvidence.mockReset();
    mocks.recordTailoringAssessment.mockReset();
    mocks.revalidatePath.mockReset();
    mocks.requireSessionToken.mockReset();
    mocks.requireSessionToken.mockResolvedValue('synthetic-session');
  });

  it('captures the exact traceability scope and revalidates the report page', async () => {
    mocks.captureTraceabilityReport.mockResolvedValue({ id: traceabilityReportId });
    const form = new FormData();
    form.set('projectId', projectId);
    form.set('requirementSetId', requirementSetId);

    const result = await captureTraceabilityReportAction({}, form);

    expect(mocks.captureTraceabilityReport).toHaveBeenCalledWith('synthetic-session', {
      projectId,
      requirementSetId,
    });
    expect(mocks.revalidatePath).toHaveBeenCalledWith(
      `/projects/${projectId}/tailoring/${requirementSetId}/traceability`,
    );
    expect(result).toEqual({ capturedReportId: traceabilityReportId });
  });

  it('rejects an invalid traceability scope before authentication or capture', async () => {
    const form = new FormData();
    form.set('projectId', 'not-a-uuid');
    form.set('requirementSetId', requirementSetId);

    const result = await captureTraceabilityReportAction({}, form);

    expect(result).toEqual({ error: 'The traceability report selector is not valid.' });
    expect(mocks.requireSessionToken).not.toHaveBeenCalled();
    expect(mocks.captureTraceabilityReport).not.toHaveBeenCalled();
  });

  it('creates a NOT_APPLICABLE request from the exact eventual assessment payload', async () => {
    mocks.createTailoringApplicabilityRequest.mockResolvedValue({ id: applicabilityRequestId });
    const form = assessmentForm();
    form.set('applicability', 'NOT_APPLICABLE');
    form.set('rationale', 'The reviewed project scope excludes this requirement.');

    const result = await createApplicabilityRequestAction({}, form);

    expect(mocks.createTailoringApplicabilityRequest).toHaveBeenCalledWith('synthetic-session', {
      projectId,
      sourceRequirementId,
      applicability: 'NOT_APPLICABLE',
      tailoringSchemeId,
      code: 'TAILOR-01',
      rationale: 'The reviewed project scope excludes this requirement.',
      supersedesAssessmentId: renderedPredecessorId,
    });
    expect(result).toEqual({ requestId: applicabilityRequestId });
  });

  it('fails closed before creating an incomplete NOT_APPLICABLE request', async () => {
    const form = assessmentForm();
    form.set('applicability', 'NOT_APPLICABLE');
    form.set('rationale', '');

    await expect(createApplicabilityRequestAction({}, form)).resolves.toEqual({
      error:
        'The NOT_APPLICABLE request needs a valid requirement, non-blank rationale, and current assessment values.',
    });
    expect(mocks.createTailoringApplicabilityRequest).not.toHaveBeenCalled();
  });

  it('approves a validated request id and preserves it for the final save', async () => {
    mocks.approveTailoringApplicabilityRequest.mockResolvedValue({
      requestId: applicabilityRequestId,
    });
    const form = new FormData();
    form.set('applicabilityRequestId', applicabilityRequestId);

    const result = await approveApplicabilityRequestAction({}, form);

    expect(mocks.approveTailoringApplicabilityRequest).toHaveBeenCalledWith(
      'synthetic-session',
      applicabilityRequestId,
    );
    expect(result).toEqual({
      approvedRequestId: applicabilityRequestId,
      submittedRequestId: applicabilityRequestId,
    });
  });

  it('surfaces the API self-approval gate without losing the request id', async () => {
    mocks.approveTailoringApplicabilityRequest.mockRejectedValue(
      new ForgeOpsApiError(
        403,
        'Self-approval of a NOT_APPLICABLE request is not permitted.',
        'FORBIDDEN',
      ),
    );
    const form = new FormData();
    form.set('applicabilityRequestId', applicabilityRequestId);

    await expect(approveApplicabilityRequestAction({}, form)).resolves.toEqual({
      error: 'Self-approval of a NOT_APPLICABLE request is not permitted.',
      submittedRequestId: applicabilityRequestId,
    });
  });

  it('freezes an explicit matrix as a status report and refreshes its revision history', async () => {
    const matrixRevisionId = '0190f000-0000-7000-8000-0000000000a1';
    mocks.freezeMatrixRevision.mockResolvedValue({ id: matrixRevisionId });

    const result = await freezeMatrixRevisionAction({}, matrixRevisionForm());

    expect(mocks.freezeMatrixRevision).toHaveBeenCalledWith(
      'synthetic-session',
      projectId,
      requirementSetId,
    );
    expect(mocks.revalidatePath).toHaveBeenCalledWith(
      `/projects/${projectId}/tailoring/${requirementSetId}`,
    );
    expect(mocks.revalidatePath).toHaveBeenCalledWith(
      `/projects/${projectId}/tailoring/${requirementSetId}/matrix-revisions`,
    );
    expect(result).toEqual({ frozenMatrixRevisionId: matrixRevisionId });
  });

  it('does not send an invalid matrix selector to the freeze API', async () => {
    const result = await freezeMatrixRevisionAction(
      {},
      matrixRevisionForm({ requirementSetId: 'not-a-uuid' }),
    );

    expect(result).toEqual({ error: 'The matrix revision selector is not valid.' });
    expect(mocks.freezeMatrixRevision).not.toHaveBeenCalled();
  });

  it('surfaces an authorization refusal from a freeze without inventing completion state', async () => {
    mocks.freezeMatrixRevision.mockRejectedValue(
      new ForgeOpsApiError(403, 'Your role cannot freeze matrix revisions.', 'FORBIDDEN'),
    );

    await expect(freezeMatrixRevisionAction({}, matrixRevisionForm())).resolves.toEqual({
      error: 'Your role cannot freeze matrix revisions.',
    });
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it('sends only the selected IDs and optional human context when asking the assistant', async () => {
    mocks.askTailoringAssistant.mockResolvedValue({});

    const result = await askTailoringAssistantAction({}, assistantRequestForm());

    expect(mocks.askTailoringAssistant).toHaveBeenCalledWith('synthetic-session', {
      projectId,
      requirementSetId,
      sourceRequirementId,
      humanQuestion: 'Does this requirement apply to the selected project?',
      additionalContext: 'The project uses the standard deployment configuration.',
      retryOfAssistantRunId: null,
    });
    expect(mocks.revalidatePath).toHaveBeenCalledWith(
      `/projects/${projectId}/tailoring/${requirementSetId}`,
    );
    expect(result).toEqual({ requested: true });
  });

  it('preserves optional human context after an assistant request error', async () => {
    mocks.askTailoringAssistant.mockRejectedValue(
      new ForgeOpsApiError(503, 'The assistant is temporarily unavailable.', 'INTERNAL'),
    );

    const result = await askTailoringAssistantAction({}, assistantRequestForm());

    expect(result).toEqual({
      error: 'The assistant is temporarily unavailable.',
      submitted: {
        humanQuestion: 'Does this requirement apply to the selected project?',
        additionalContext: 'The project uses the standard deployment configuration.',
      },
    });
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it('carries the prior run only when the person explicitly retries a failed request', async () => {
    mocks.askTailoringAssistant.mockResolvedValue({});

    await askTailoringAssistantAction(
      {},
      assistantRequestForm({ retryOfAssistantRunId: assistantRunId }),
    );

    expect(mocks.askTailoringAssistant).toHaveBeenCalledWith(
      'synthetic-session',
      expect.objectContaining({ retryOfAssistantRunId: assistantRunId }),
    );
  });

  it('records acceptance without sending a confidence value from the proposal', async () => {
    mocks.recordAssistantDisposition.mockResolvedValue({});

    const result = await recordAssistantDispositionAction({}, assistantDispositionForm());

    expect(mocks.recordAssistantDisposition).toHaveBeenCalledWith(
      'synthetic-session',
      assistantRunId,
      {
        action: 'ACCEPT',
        evidence: [],
      },
    );
    expect(mocks.revalidatePath).toHaveBeenCalledWith(
      `/projects/${projectId}/tailoring/${requirementSetId}`,
    );
    expect(result).toEqual({ completed: 'ACCEPT' });
  });

  it('passes edited values only through the edit-and-accept disposition', async () => {
    mocks.recordAssistantDisposition.mockResolvedValue({});

    const result = await recordAssistantDispositionAction(
      {},
      assistantDispositionForm({
        action: 'EDIT_AND_ACCEPT',
        applicability: 'NOT_APPLICABLE',
        applicabilityRequestId,
        code: '',
        rationale: 'The project excludes this optional interface.',
      }),
    );

    expect(mocks.recordAssistantDisposition).toHaveBeenCalledWith(
      'synthetic-session',
      assistantRunId,
      {
        action: 'EDIT_AND_ACCEPT',
        assessment: {
          applicability: 'NOT_APPLICABLE',
          code: null,
          rationale: 'The project excludes this optional interface.',
        },
        applicabilityRequestId,
        evidence: [],
      },
    );
    expect(result).toEqual({ completed: 'EDIT_AND_ACCEPT' });
  });

  it('records rejection without changing the assessment request', async () => {
    mocks.recordAssistantDisposition.mockResolvedValue({});

    const result = await recordAssistantDispositionAction(
      {},
      assistantDispositionForm({
        action: 'REJECT',
        rejectionReason: 'The stated scope premise is not supported by the project record.',
      }),
    );

    expect(mocks.recordAssistantDisposition).toHaveBeenCalledWith(
      'synthetic-session',
      assistantRunId,
      {
        action: 'REJECT',
        rejectionReason: 'The stated scope premise is not supported by the project record.',
      },
    );
    expect(mocks.recordTailoringAssessment).not.toHaveBeenCalled();
    expect(result).toEqual({ completed: 'REJECT' });
  });

  it('sends one fully specified frozen-artifact link with a manual assessment', async () => {
    mocks.recordTailoringAssessment.mockResolvedValue({});
    const form = assessmentForm();
    form.set('evidenceArtifactDocumentRevisionId', artifactDocumentRevisionId);
    form.set('evidenceSummary', 'The released artifact supports this human judgement.');
    form.set('evidenceSourceLabel', 'Artifact revision A');

    const result = await recordTailoringAssessmentAction({}, form);

    expect(mocks.recordTailoringAssessment).toHaveBeenCalledWith('synthetic-session', {
      projectId,
      sourceRequirementId,
      applicability: 'APPLICABLE',
      tailoringSchemeId,
      code: 'TAILOR-01',
      rationale: 'The reviewed evidence supports this judgement.',
      evidence: [
        {
          artifactDocumentRevisionId,
          summary: 'The released artifact supports this human judgement.',
          sourceLabel: 'Artifact revision A',
        },
      ],
      supersedesAssessmentId: renderedPredecessorId,
    });
    expect(result).toEqual({ saved: true });
  });

  it('forwards the independently approved request id with a manual NOT_APPLICABLE save', async () => {
    mocks.recordTailoringAssessment.mockResolvedValue({});
    const form = assessmentForm();
    form.set('applicability', 'NOT_APPLICABLE');
    form.set('applicabilityRequestId', applicabilityRequestId);
    form.set('rationale', 'The independently reviewed project scope excludes this requirement.');

    await recordTailoringAssessmentAction({}, form);

    expect(mocks.recordTailoringAssessment).toHaveBeenCalledWith(
      'synthetic-session',
      expect.objectContaining({
        applicability: 'NOT_APPLICABLE',
        applicabilityRequestId,
        rationale: 'The independently reviewed project scope excludes this requirement.',
      }),
    );
  });

  it('does not silently drop a partial evidence fieldset', async () => {
    const form = assessmentForm();
    form.set('evidenceArtifactDocumentRevisionId', artifactDocumentRevisionId);

    await expect(recordTailoringAssessmentAction({}, form)).resolves.toMatchObject({
      error: 'The assessment form includes an invalid reference or value.',
    });
    expect(mocks.recordTailoringAssessment).not.toHaveBeenCalled();
  });

  it('carries immutable evidence through assistant acceptance without proposal confidence', async () => {
    mocks.recordAssistantDisposition.mockResolvedValue({});
    const form = assistantDispositionForm();
    form.set('evidenceArtifactDocumentRevisionId', artifactDocumentRevisionId);
    form.set('evidenceSummary', 'The artifact supports accepting this proposal.');
    form.set('evidenceSourceLabel', 'Evidence register A');

    await recordAssistantDispositionAction({}, form);

    expect(mocks.recordAssistantDisposition).toHaveBeenCalledWith(
      'synthetic-session',
      assistantRunId,
      {
        action: 'ACCEPT',
        evidence: [
          {
            artifactDocumentRevisionId,
            summary: 'The artifact supports accepting this proposal.',
            sourceLabel: 'Evidence register A',
          },
        ],
      },
    );
  });

  it('records a standalone evidence link only against a validated assessment id', async () => {
    mocks.recordTailoringEvidence.mockResolvedValue({});

    const result = await recordTailoringEvidenceAction({}, evidenceForm());

    expect(mocks.recordTailoringEvidence).toHaveBeenCalledWith(
      'synthetic-session',
      tailoringAssessmentId,
      {
        artifactDocumentRevisionId,
        summary: 'The released artifact establishes the project configuration.',
        sourceLabel: 'Configuration baseline A',
      },
    );
    expect(result).toEqual({ saved: true });

    await expect(
      recordTailoringEvidenceAction({}, evidenceForm({ tailoringAssessmentId: 'not-a-uuid' })),
    ).resolves.toMatchObject({
      error: 'The evidence link includes an invalid reference or value.',
    });
  });

  it('links only the explicit CLOSURE_ACTION type and preserves a closure API refusal', async () => {
    mocks.linkGapClosureAction.mockResolvedValue({});
    mocks.closeTailoringGap.mockRejectedValue(
      new ForgeOpsApiError(409, 'Every linked closure action must be closed.', 'CONFLICT'),
    );

    await expect(linkGapClosureActionAction({}, gapActionForm())).resolves.toEqual({
      linked: true,
    });
    expect(mocks.linkGapClosureAction).toHaveBeenCalledWith('synthetic-session', gapId, {
      projectId,
      workItemId,
      linkType: 'CLOSURE_ACTION',
    });

    await expect(closeTailoringGapAction({}, gapActionForm())).resolves.toMatchObject({
      error: 'Every linked closure action must be closed.',
      submitted: {
        closureRationale:
          'The typed closure action has been verified and the condition is resolved.',
      },
    });
  });

  it('forwards the browser-converted external-acceptance instant to the typed gap close request', async () => {
    mocks.closeTailoringGap.mockResolvedValue({});

    const result = await closeTailoringGapAction({}, gapActionForm());

    expect(mocks.closeTailoringGap).toHaveBeenCalledWith(
      'synthetic-session',
      gapId,
      expect.objectContaining({
        closureRationale:
          'The typed closure action has been verified and the condition is resolved.',
        externalAcceptanceReference: 'ACCEPT-42',
        externalAcceptedAt: '2026-08-03T17:30:00.000Z',
      }),
    );
    expect(result).toEqual({ closed: true });
  });

  it('refuses a raw naive timestamp rather than interpreting it in the server timezone', async () => {
    const result = await closeTailoringGapAction(
      {},
      gapActionForm({ externalAcceptedAt: '2026-08-03T12:30' }),
    );

    expect(result).toMatchObject({
      error: 'The gap closure includes an invalid reference or value.',
      submitted: { externalAcceptedAt: '2026-08-03T12:30' },
    });
    expect(mocks.closeTailoringGap).not.toHaveBeenCalled();
  });

  it('requires a reload rather than adopting an unseen winner after a version conflict', async () => {
    mocks.recordTailoringAssessment.mockRejectedValue(
      new ForgeOpsApiError(
        409,
        'This assessment has changed; reload the matrix before retrying.',
        'VERSION_CONFLICT',
        { currentAssessmentId: unseenWinnerId },
      ),
    );

    const result = await recordTailoringAssessmentAction({}, assessmentForm());

    expect(mocks.recordTailoringAssessment).toHaveBeenCalledWith(
      'synthetic-session',
      expect.objectContaining({ supersedesAssessmentId: renderedPredecessorId }),
    );
    expect(result).toEqual({
      error: 'This assessment has changed; reload the matrix before retrying.',
      submitted: {
        applicability: 'APPLICABLE',
        code: 'TAILOR-01',
        rationale: 'The reviewed evidence supports this judgement.',
        tailoringSchemeId,
        evidenceArtifactDocumentRevisionId: '',
        evidenceSummary: '',
        evidenceSourceLabel: '',
      },
      reloadRequired: true,
    });
    expect(result).not.toHaveProperty('supersedesAssessmentId');
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it('requires a reload rather than retrying a disposition against an unseen assessment', async () => {
    mocks.recordAssistantDisposition.mockRejectedValue(
      new ForgeOpsApiError(
        409,
        'This assessment has changed; reload the matrix before retrying.',
        'VERSION_CONFLICT',
        { currentAssessmentId: unseenWinnerId },
      ),
    );

    const result = await recordAssistantDispositionAction({}, assistantDispositionForm());

    expect(result).toEqual({
      error: 'This assessment has changed; reload the matrix before retrying.',
      submitted: {
        action: 'ACCEPT',
        applicability: 'APPLICABLE',
        code: 'TAILOR-01',
        rationale: 'The reviewed evidence supports this judgement.',
        rejectionReason: '',
        evidenceArtifactDocumentRevisionId: '',
        evidenceSummary: '',
        evidenceSourceLabel: '',
      },
      reloadRequired: true,
    });
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });
});
