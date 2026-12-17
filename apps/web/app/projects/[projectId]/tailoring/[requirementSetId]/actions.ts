// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use server';

import { revalidatePath } from 'next/cache';
import {
  AssistantDispositionRequestSchema,
  AssistantDispositionSchema,
  GapCloseRequestSchema,
  GapPathSchema,
  GapWorkItemCreateRequestSchema,
  TailoringApplicabilityRequestInputSchema,
  TailoringApplicabilityRequestPathSchema,
  TailoringAssessmentInputSchema,
  TailoringAssessmentPathSchema,
  TailoringAssistantRequestSchema,
  TailoringEvidenceCreateRequestSchema,
  TailoringEvidenceInputSchema,
  TailoringMatrixQuerySchema,
  TraceabilityReportCaptureRequestSchema,
  type AssistantDispositionAction,
  type AssistantDispositionRequest,
  type TailoringAssessmentInput,
} from '@forgeops/shared';

import {
  approveTailoringApplicabilityRequest,
  askTailoringAssistant,
  captureTraceabilityReport,
  closeTailoringGap,
  createTailoringApplicabilityRequest,
  freezeMatrixRevision,
  ForgeOpsApiError,
  linkGapClosureAction,
  recordAssistantDisposition,
  recordTailoringEvidence,
  recordTailoringAssessment,
} from '../../../../../lib/forgeops-api';
import { requireSessionToken } from '../../../../../lib/session';

/** Values echoed after a rejected save so an editor never loses its work. */
export interface SubmittedAssessment {
  applicability: string;
  applicabilityRequestId?: string;
  code: string;
  rationale: string;
  tailoringSchemeId: string | null;
  evidenceArtifactDocumentRevisionId: string;
  evidenceSummary: string;
  evidenceSourceLabel: string;
}

export interface AssessmentActionState {
  error?: string;
  saved?: boolean;
  submitted?: SubmittedAssessment;
  /** A newer decision exists and must be rendered before another write. */
  reloadRequired?: boolean;
}

export interface ApplicabilityRequestActionState {
  error?: string;
  requestId?: string;
}

export interface ApplicabilityApprovalActionState {
  approvedRequestId?: string;
  error?: string;
  submittedRequestId?: string;
}

/** Values echoed after a rejected model request, so optional context is not lost. */
export interface SubmittedAssistantRequest {
  humanQuestion: string;
  additionalContext: string;
}

export interface AssistantRequestActionState {
  error?: string;
  requested?: boolean;
  submitted?: SubmittedAssistantRequest;
}

/** Values echoed after a rejected human disposition. */
export interface SubmittedAssistantDisposition {
  action: string;
  applicability: string;
  applicabilityRequestId?: string;
  code: string;
  rationale: string;
  rejectionReason: string;
  evidenceArtifactDocumentRevisionId: string;
  evidenceSummary: string;
  evidenceSourceLabel: string;
}

export interface AssistantDispositionActionState {
  error?: string;
  completed?: AssistantDispositionAction;
  submitted?: SubmittedAssistantDisposition;
  /** A new current assessment exists and must be rendered before another write. */
  reloadRequired?: boolean;
}

function formText(formData: FormData, name: string): string {
  const value = formData.get(name);

  return typeof value === 'string' ? value : '';
}

function nullWhenBlank(value: string): string | null {
  return value.trim() === '' ? null : value;
}

export interface EvidenceActionState {
  error?: string;
  saved?: boolean;
  submitted?: {
    artifactDocumentRevisionId: string;
    summary: string;
    sourceLabel: string;
  };
}

export interface GapLinkActionState {
  error?: string;
  linked?: boolean;
  submittedWorkItemId?: string;
}

export interface GapCloseActionState {
  error?: string;
  closed?: boolean;
  submitted?: {
    closureRationale: string;
    externalAcceptanceReference: string;
    externalAcceptedAt: string;
  };
}

export interface MatrixRevisionFreezeActionState {
  error?: string;
  frozenMatrixRevisionId?: string;
}

/**
 * A blank fieldset deliberately means no evidence. Any partial fieldset is an
 * error rather than a silently dropped annotation, because evidence must name
 * both the frozen artifact and the assessment-facing summary.
 */
function optionalEvidence(formData: FormData) {
  const artifactDocumentRevisionId = formText(formData, 'evidenceArtifactDocumentRevisionId');
  const summary = formText(formData, 'evidenceSummary');
  const sourceLabel = formText(formData, 'evidenceSourceLabel');

  if (
    artifactDocumentRevisionId.trim() === '' &&
    summary.trim() === '' &&
    sourceLabel.trim() === ''
  ) {
    return { valid: true as const, evidence: [] };
  }

  const parsed = TailoringEvidenceInputSchema.safeParse({
    artifactDocumentRevisionId,
    summary,
    sourceLabel: nullWhenBlank(sourceLabel),
  });

  return parsed.success
    ? { valid: true as const, evidence: [parsed.data] }
    : { valid: false as const, evidence: [] };
}

function matrixPath(projectId: string, requirementSetId: string): string {
  return `/projects/${encodeURIComponent(projectId)}/tailoring/${encodeURIComponent(requirementSetId)}`;
}

function matrixRevisionsPath(projectId: string, requirementSetId: string): string {
  return `${matrixPath(projectId, requirementSetId)}/matrix-revisions`;
}

/**
 * Creates the immutable, payload-bound request that must be independently
 * approved before a NOT_APPLICABLE assessment can be recorded. This action
 * reads the same named controls as the eventual save, so the API digest binds
 * the exact scheme, code, rationale, and optimistic predecessor the person saw.
 */
export async function createApplicabilityRequestAction(
  _previous: ApplicabilityRequestActionState,
  formData: FormData,
): Promise<ApplicabilityRequestActionState> {
  const matrix = TailoringMatrixQuerySchema.safeParse({
    projectId: formText(formData, 'projectId'),
    requirementSetId: formText(formData, 'requirementSetId'),
  });
  const request = TailoringApplicabilityRequestInputSchema.safeParse({
    projectId: formText(formData, 'projectId'),
    sourceRequirementId: formText(formData, 'sourceRequirementId'),
    applicability: formText(formData, 'applicability'),
    tailoringSchemeId: nullWhenBlank(formText(formData, 'tailoringSchemeId')),
    code: nullWhenBlank(formText(formData, 'code')),
    rationale: formText(formData, 'rationale'),
    supersedesAssessmentId: nullWhenBlank(formText(formData, 'supersedesAssessmentId')),
  });

  if (!matrix.success || !request.success || matrix.data.projectId !== request.data.projectId) {
    return {
      error:
        'The NOT_APPLICABLE request needs a valid requirement, non-blank rationale, and current assessment values.',
    };
  }

  try {
    const created = await createTailoringApplicabilityRequest(
      await requireSessionToken(),
      request.data,
    );

    return { requestId: created.id };
  } catch (error) {
    if (error instanceof ForgeOpsApiError) {
      return { error: error.message };
    }

    throw error;
  }
}

/**
 * Records the independent Quality Engineer approval for a request id. The API
 * remains authoritative for role, tenant, duplicate, and self-approval gates.
 */
export async function approveApplicabilityRequestAction(
  _previous: ApplicabilityApprovalActionState,
  formData: FormData,
): Promise<ApplicabilityApprovalActionState> {
  const submittedRequestId = formText(formData, 'applicabilityRequestId').trim();
  const request = TailoringApplicabilityRequestPathSchema.safeParse({
    requestId: submittedRequestId,
  });

  if (!request.success) {
    return {
      error: 'Enter a valid NOT_APPLICABLE request id before approving it.',
      submittedRequestId,
    };
  }

  try {
    const approval = await approveTailoringApplicabilityRequest(
      await requireSessionToken(),
      request.data.requestId,
    );

    return {
      approvedRequestId: approval.requestId,
      submittedRequestId: approval.requestId,
    };
  } catch (error) {
    if (error instanceof ForgeOpsApiError) {
      return { error: error.message, submittedRequestId };
    }

    throw error;
  }
}

/**
 * Freezing records the current status rather than declaring the work complete.
 * The API remains the authority for the Engineer/Quality role gate and
 * materializes every report value server-side from the explicit selectors.
 */
export async function freezeMatrixRevisionAction(
  _previous: MatrixRevisionFreezeActionState,
  formData: FormData,
): Promise<MatrixRevisionFreezeActionState> {
  const matrix = TailoringMatrixQuerySchema.safeParse({
    projectId: formText(formData, 'projectId'),
    requirementSetId: formText(formData, 'requirementSetId'),
  });

  if (!matrix.success) {
    return { error: 'The matrix revision selector is not valid.' };
  }

  try {
    const revision = await freezeMatrixRevision(
      await requireSessionToken(),
      matrix.data.projectId,
      matrix.data.requirementSetId,
    );

    revalidatePath(matrixPath(matrix.data.projectId, matrix.data.requirementSetId));
    revalidatePath(matrixRevisionsPath(matrix.data.projectId, matrix.data.requirementSetId));

    return { frozenMatrixRevisionId: revision.id };
  } catch (error) {
    if (error instanceof ForgeOpsApiError) {
      return { error: error.message };
    }

    throw error;
  }
}

/**
 * This action validates transport shape and preserves the person's input. The
 * API remains the authority for role gates, the rationale rule, tenancy, and
 * whether the predecessor is still current.
 */
export async function recordTailoringAssessmentAction(
  _previous: AssessmentActionState,
  formData: FormData,
): Promise<AssessmentActionState> {
  const projectId = formText(formData, 'projectId');
  const requirementSetId = formText(formData, 'requirementSetId');
  const sourceRequirementId = formText(formData, 'sourceRequirementId');
  const applicability = formText(formData, 'applicability');
  const applicabilityRequestId = formText(formData, 'applicabilityRequestId');
  const code = formText(formData, 'code');
  const rationale = formText(formData, 'rationale');
  const tailoringSchemeId = formText(formData, 'tailoringSchemeId');
  const supersedesAssessmentId = formText(formData, 'supersedesAssessmentId');
  const evidence = optionalEvidence(formData);
  const submitted = {
    applicability,
    ...(applicabilityRequestId.trim() === '' ? {} : { applicabilityRequestId }),
    code,
    rationale,
    tailoringSchemeId: nullWhenBlank(tailoringSchemeId),
    evidenceArtifactDocumentRevisionId: formText(formData, 'evidenceArtifactDocumentRevisionId'),
    evidenceSummary: formText(formData, 'evidenceSummary'),
    evidenceSourceLabel: formText(formData, 'evidenceSourceLabel'),
  };

  // These ids determine both the API request and the cache entry that may be
  // invalidated, so validate them before they become a path or request field.
  const matrix = TailoringMatrixQuerySchema.safeParse({ projectId, requirementSetId });
  const sourceRequirement =
    TailoringAssessmentInputSchema.shape.sourceRequirementId.safeParse(sourceRequirementId);
  const parsedApplicability =
    TailoringAssessmentInputSchema.shape.applicability.safeParse(applicability);
  const parsedCode = TailoringAssessmentInputSchema.shape.code.safeParse(nullWhenBlank(code));
  const parsedRationale = TailoringAssessmentInputSchema.shape.rationale.safeParse(
    nullWhenBlank(rationale),
  );
  const parsedTailoringSchemeId = TailoringAssessmentInputSchema.shape.tailoringSchemeId.safeParse(
    nullWhenBlank(tailoringSchemeId),
  );
  const parsedPredecessor = TailoringAssessmentInputSchema.shape.supersedesAssessmentId.safeParse(
    nullWhenBlank(supersedesAssessmentId),
  );
  const parsedApplicabilityRequestId =
    TailoringAssessmentInputSchema.shape.applicabilityRequestId.safeParse(
      nullWhenBlank(applicabilityRequestId),
    );

  if (
    !matrix.success ||
    !sourceRequirement.success ||
    !parsedApplicability.success ||
    !parsedCode.success ||
    !parsedRationale.success ||
    !parsedTailoringSchemeId.success ||
    !parsedPredecessor.success ||
    !parsedApplicabilityRequestId.success ||
    (parsedApplicability.data === 'NOT_APPLICABLE' && parsedApplicabilityRequestId.data === null) ||
    !evidence.valid
  ) {
    return {
      error: 'The assessment form includes an invalid reference or value.',
      submitted,
    };
  }

  const request: TailoringAssessmentInput = {
    projectId: matrix.data.projectId,
    sourceRequirementId: sourceRequirement.data,
    applicability: parsedApplicability.data,
    tailoringSchemeId: parsedTailoringSchemeId.data,
    code: parsedCode.data,
    rationale: parsedRationale.data,
    evidence: evidence.evidence,
    supersedesAssessmentId: parsedPredecessor.data,
    ...(parsedApplicabilityRequestId.data === null
      ? {}
      : { applicabilityRequestId: parsedApplicabilityRequestId.data }),
  };

  try {
    await recordTailoringAssessment(await requireSessionToken(), request);
  } catch (error) {
    if (error instanceof ForgeOpsApiError) {
      if (error.code === 'VERSION_CONFLICT') {
        // Do not replace the predecessor with an unseen winner. Doing so turns
        // a second click into an authorization to supersede a decision the
        // adjudicator has never inspected. Preserve their entered values, but
        // make a fresh matrix read a deliberate prerequisite to another write.
        return {
          error: error.message,
          submitted,
          reloadRequired: true,
        };
      }

      return {
        error: error.message,
        submitted,
      };
    }

    throw error;
  }

  revalidatePath(matrixPath(matrix.data.projectId, matrix.data.requirementSetId));

  return { saved: true };
}

/**
 * Requests a new proposal. The form carries only selected identifiers and
 * optional human context; the API loads the immutable requirement and all other
 * grounded context itself.
 */
export async function askTailoringAssistantAction(
  _previous: AssistantRequestActionState,
  formData: FormData,
): Promise<AssistantRequestActionState> {
  const projectId = formText(formData, 'projectId');
  const requirementSetId = formText(formData, 'requirementSetId');
  const sourceRequirementId = formText(formData, 'sourceRequirementId');
  const humanQuestion = formText(formData, 'humanQuestion');
  const additionalContext = formText(formData, 'additionalContext');
  const retryOfAssistantRunId = formText(formData, 'retryOfAssistantRunId');
  const submitted = { humanQuestion, additionalContext };
  const request = TailoringAssistantRequestSchema.safeParse({
    projectId,
    requirementSetId,
    sourceRequirementId,
    humanQuestion: nullWhenBlank(humanQuestion),
    additionalContext: nullWhenBlank(additionalContext),
    retryOfAssistantRunId: nullWhenBlank(retryOfAssistantRunId),
  });

  if (!request.success) {
    return {
      error: 'The assistant request includes an invalid reference or value.',
      submitted,
    };
  }

  try {
    await askTailoringAssistant(await requireSessionToken(), request.data);
  } catch (error) {
    if (error instanceof ForgeOpsApiError) {
      return { error: error.message, submitted };
    }

    throw error;
  }

  revalidatePath(matrixPath(request.data.projectId, request.data.requirementSetId));

  return { requested: true };
}

/**
 * Records one explicit human disposition of a proposal. The API, not this
 * action, checks adjudicator authority, run/proposal tenancy, the proposal's
 * scheme, and the current assessment predecessor before changing any record.
 */
export async function recordAssistantDispositionAction(
  _previous: AssistantDispositionActionState,
  formData: FormData,
): Promise<AssistantDispositionActionState> {
  const projectId = formText(formData, 'projectId');
  const requirementSetId = formText(formData, 'requirementSetId');
  const assistantRunId = formText(formData, 'assistantRunId');
  const action = formText(formData, 'action');
  const applicability = formText(formData, 'applicability');
  const applicabilityRequestId = formText(formData, 'applicabilityRequestId');
  const code = formText(formData, 'code');
  const rationale = formText(formData, 'rationale');
  const rejectionReason = formText(formData, 'rejectionReason');
  const evidence =
    action === 'REJECT' ? { valid: true as const, evidence: [] } : optionalEvidence(formData);
  const submitted = {
    action,
    applicability,
    ...(applicabilityRequestId.trim() === '' ? {} : { applicabilityRequestId }),
    code,
    rationale,
    rejectionReason,
    evidenceArtifactDocumentRevisionId: formText(formData, 'evidenceArtifactDocumentRevisionId'),
    evidenceSummary: formText(formData, 'evidenceSummary'),
    evidenceSourceLabel: formText(formData, 'evidenceSourceLabel'),
  };
  const matrix = TailoringMatrixQuerySchema.safeParse({ projectId, requirementSetId });
  const run = AssistantDispositionSchema.shape.assistantRunId.safeParse(assistantRunId);
  let disposition: { success: true; data: AssistantDispositionRequest } | { success: false };

  if (action === 'EDIT_AND_ACCEPT') {
    disposition = AssistantDispositionRequestSchema.safeParse({
      action,
      assessment: {
        applicability,
        code: nullWhenBlank(code),
        rationale: nullWhenBlank(rationale),
      },
      ...(applicabilityRequestId.trim() === '' ? {} : { applicabilityRequestId }),
      evidence: evidence.evidence,
    });
  } else if (action === 'REJECT') {
    disposition = AssistantDispositionRequestSchema.safeParse({
      action,
      rejectionReason: nullWhenBlank(rejectionReason),
    });
  } else {
    disposition = AssistantDispositionRequestSchema.safeParse({
      action,
      ...(applicabilityRequestId.trim() === '' ? {} : { applicabilityRequestId }),
      evidence: evidence.evidence,
    });
  }

  if (!matrix.success || !run.success || !disposition.success || !evidence.valid) {
    return {
      error: 'The assistant decision includes an invalid reference or value.',
      submitted,
    };
  }

  try {
    await recordAssistantDisposition(await requireSessionToken(), run.data, disposition.data);
  } catch (error) {
    if (error instanceof ForgeOpsApiError) {
      if (error.code === 'VERSION_CONFLICT') {
        return {
          error: error.message,
          submitted,
          reloadRequired: true,
        };
      }

      return { error: error.message, submitted };
    }

    throw error;
  }

  revalidatePath(matrixPath(matrix.data.projectId, matrix.data.requirementSetId));

  return { completed: disposition.data.action };
}

/** Records one additional artifact-bound evidence link for the current assessment. */
export async function recordTailoringEvidenceAction(
  _previous: EvidenceActionState,
  formData: FormData,
): Promise<EvidenceActionState> {
  const projectId = formText(formData, 'projectId');
  const requirementSetId = formText(formData, 'requirementSetId');
  const tailoringAssessmentId = formText(formData, 'tailoringAssessmentId');
  const submitted = {
    artifactDocumentRevisionId: formText(formData, 'evidenceArtifactDocumentRevisionId'),
    summary: formText(formData, 'evidenceSummary'),
    sourceLabel: formText(formData, 'evidenceSourceLabel'),
  };
  const matrix = TailoringMatrixQuerySchema.safeParse({ projectId, requirementSetId });
  const assessment = TailoringAssessmentPathSchema.safeParse({ tailoringAssessmentId });
  const evidence = TailoringEvidenceCreateRequestSchema.safeParse({
    artifactDocumentRevisionId: submitted.artifactDocumentRevisionId,
    summary: submitted.summary,
    sourceLabel: nullWhenBlank(submitted.sourceLabel),
  });

  if (!matrix.success || !assessment.success || !evidence.success) {
    return { error: 'The evidence link includes an invalid reference or value.', submitted };
  }

  try {
    await recordTailoringEvidence(
      await requireSessionToken(),
      assessment.data.tailoringAssessmentId,
      evidence.data,
    );
  } catch (error) {
    if (error instanceof ForgeOpsApiError) {
      return { error: error.message, submitted };
    }

    throw error;
  }

  revalidatePath(matrixPath(matrix.data.projectId, matrix.data.requirementSetId));

  return { saved: true };
}

/** Links one existing same-project WorkItem under the explicit CLOSURE_ACTION type. */
export async function linkGapClosureActionAction(
  _previous: GapLinkActionState,
  formData: FormData,
): Promise<GapLinkActionState> {
  const projectId = formText(formData, 'projectId');
  const requirementSetId = formText(formData, 'requirementSetId');
  const gapId = formText(formData, 'gapId');
  const workItemId = formText(formData, 'workItemId');
  const matrix = TailoringMatrixQuerySchema.safeParse({ projectId, requirementSetId });
  const gap = GapPathSchema.safeParse({ gapId });
  const request = GapWorkItemCreateRequestSchema.safeParse({
    projectId,
    workItemId,
    linkType: 'CLOSURE_ACTION',
  });

  if (!matrix.success || !gap.success || !request.success) {
    return {
      error: 'The closure-action link includes an invalid reference or value.',
      submittedWorkItemId: workItemId,
    };
  }

  try {
    await linkGapClosureAction(await requireSessionToken(), gap.data.gapId, request.data);
  } catch (error) {
    if (error instanceof ForgeOpsApiError) {
      return { error: error.message, submittedWorkItemId: workItemId };
    }

    throw error;
  }

  revalidatePath(matrixPath(matrix.data.projectId, matrix.data.requirementSetId));

  return { linked: true };
}

/** Requests closure of a durable gap; the API checks every linked action and acceptance record. */
export async function closeTailoringGapAction(
  _previous: GapCloseActionState,
  formData: FormData,
): Promise<GapCloseActionState> {
  const projectId = formText(formData, 'projectId');
  const requirementSetId = formText(formData, 'requirementSetId');
  const gapId = formText(formData, 'gapId');
  const submitted = {
    closureRationale: formText(formData, 'closureRationale'),
    externalAcceptanceReference: formText(formData, 'externalAcceptanceReference'),
    externalAcceptedAt: formText(formData, 'externalAcceptedAt'),
  };
  const matrix = TailoringMatrixQuerySchema.safeParse({ projectId, requirementSetId });
  const gap = GapPathSchema.safeParse({ gapId });
  // A `datetime-local` value must have become a timezone-bearing ISO instant
  // in GapPanel before it reaches this server action. Never let a server's
  // timezone reinterpret a person's browser-local civil time.
  const request = GapCloseRequestSchema.safeParse({
    closureRationale: submitted.closureRationale,
    externalAcceptanceReference: nullWhenBlank(submitted.externalAcceptanceReference),
    externalAcceptedAt: nullWhenBlank(submitted.externalAcceptedAt),
  });

  if (!matrix.success || !gap.success || !request.success) {
    return { error: 'The gap closure includes an invalid reference or value.', submitted };
  }

  try {
    await closeTailoringGap(await requireSessionToken(), gap.data.gapId, request.data);
  } catch (error) {
    if (error instanceof ForgeOpsApiError) {
      return { error: error.message, submitted };
    }

    throw error;
  }

  revalidatePath(matrixPath(matrix.data.projectId, matrix.data.requirementSetId));

  return { closed: true };
}

export interface TraceabilityCaptureActionState {
  error?: string;
  capturedReportId?: string;
}

/** Captures an immutable traceability report snapshot for the requirement set. */
export async function captureTraceabilityReportAction(
  _previous: TraceabilityCaptureActionState,
  formData: FormData,
): Promise<TraceabilityCaptureActionState> {
  const projectId = formText(formData, 'projectId');
  const requirementSetId = formText(formData, 'requirementSetId');

  const scope = TraceabilityReportCaptureRequestSchema.safeParse({ projectId, requirementSetId });

  if (!scope.success) {
    return { error: 'The traceability report selector is not valid.' };
  }

  try {
    const report = await captureTraceabilityReport(await requireSessionToken(), scope.data);

    revalidatePath(
      `/projects/${encodeURIComponent(scope.data.projectId)}/tailoring/${encodeURIComponent(
        scope.data.requirementSetId,
      )}/traceability`,
    );

    return { capturedReportId: report.id };
  } catch (error) {
    if (error instanceof ForgeOpsApiError) {
      return { error: error.message };
    }

    throw error;
  }
}
