// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use server';

import { revalidatePath } from 'next/cache';
import {
  AdjudicationEvidenceFactSchema,
  AdjudicationImplementationFactSchema,
  AdjudicationLifecycleTriggerSchema,
  AdjudicationVerificationFactSchema,
  ApplicabilitySchema,
  SessionClaimConfidenceSchema,
  SessionClaimKindSchema,
  SourceRequirementSchema,
  TailoringMatrixQuerySchema,
  type AdjudicationJudgmentAcceptRequest,
} from '@forgeops/shared';

import {
  answerAdjudicationAdvisor,
  askAdjudicationAdvisor,
  confirmAdjudicationActionWorkItem,
  createAdjudicationSession,
  recordAdjudicationJudgments,
  recordAdjudicationSessionClaim,
  retryAdjudicationAdvisorProposal,
} from '../../../../../lib/adjudication-api';
import { ForgeOpsApiError } from '../../../../../lib/forgeops-api';
import { requireSessionToken } from '../../../../../lib/session';

const idSchema = SourceRequirementSchema.shape.id;

export interface StartSessionActionState {
  error?: string;
  createdSessionId?: string;
}

export interface AdvisorQuestionActionState {
  error?: string;
  asked?: boolean;
  submittedHumanQuestion?: string;
  submittedAdditionalContext?: string;
}

export interface AdvisorAnswerActionState {
  error?: string;
  answered?: boolean;
  /** Kept exactly as entered after a rejected submission. */
  submittedAnswerText?: string;
}

export interface AdvisorProposalRetryActionState {
  error?: string;
  retried?: boolean;
}

export interface SessionClaimActionState {
  error?: string;
  recorded?: boolean;
  submittedKind?: string;
  submittedStatement?: string;
  submittedSourceLabel?: string;
  submittedConfidence?: string;
}

interface SubmittedJudgmentValues {
  advisorProposalTurnId: string;
  sourceRequirementId: string;
  tailoringSchemeId: string;
  expectedContractDispositionJudgmentId: string;
  expectedExecutionReadinessJudgmentId: string;
  expectedResponsibilityAuthorityJudgmentId: string;
  applicability: string;
  tailoringCodeId: string;
  contractRationale: string;
  scopeBasisSessionClaimId: string;
  implementationFact: string;
  verificationFact: string;
  evidenceFact: string;
  lifecycleTriggerDescription: string;
  lifecycleTriggerExpectedAt: string;
  lifecycleTriggerSourceSessionClaimId: string;
  externalDependency: string;
  obligatedActor: string;
  performingOrganization: string;
  decisionAuthority: string;
  supportingOrganization: string;
  responsibilityExternalDependency: string;
  responsibilityConfidence: string;
  evidenceDocumentRevisionIds: string[];
  openActionRecordIds: string[];
  readinessBasisSessionClaimIds: string[];
  responsibilityBasisSessionClaimIds: string[];
}

export interface HumanJudgmentActionState {
  error?: string;
  accepted?: boolean;
  submitted?: SubmittedJudgmentValues;
}

export interface ActionConfirmationActionState {
  error?: string;
  confirmed?: boolean;
}

function formText(formData: FormData, name: string): string {
  const value = formData.get(name);

  return typeof value === 'string' ? value : '';
}

function adjudicationSessionsPath(projectId: string): string {
  return `/projects/${encodeURIComponent(projectId)}/adjudication-sessions`;
}

function adjudicationSessionPath(projectId: string, sessionId: string): string {
  return `${adjudicationSessionsPath(projectId)}/${encodeURIComponent(sessionId)}`;
}

function asId(value: string): string | null {
  const parsed = idSchema.safeParse(value);

  return parsed.success ? parsed.data : null;
}

function asOptionalId(value: string): string | null | undefined {
  if (value === '') {
    return null;
  }

  return asId(value) ?? undefined;
}

function asOptionalIsoDateTime(value: string): string | null | undefined {
  if (value === '') {
    return null;
  }

  const parsed = AdjudicationLifecycleTriggerSchema.shape.expectedAt.safeParse(value);

  return parsed.success ? parsed.data : undefined;
}

function optionalRawText(value: string, maximumLength: number): string | null | undefined {
  if (value.trim() === '') {
    return null;
  }

  return value.length <= maximumLength ? value : undefined;
}

function requiredRawText(value: string, maximumLength: number): string | undefined {
  if (value.trim() === '' || value.length > maximumLength) {
    return undefined;
  }

  return value;
}

function formIdList(formData: FormData, name: string): string[] | undefined {
  const values = formData.getAll(name);
  const parsed: string[] = [];

  for (const value of values) {
    if (typeof value !== 'string') {
      return undefined;
    }

    const id = asId(value);
    if (!id) {
      return undefined;
    }
    parsed.push(id);
  }

  return new Set(parsed).size === parsed.length ? parsed : undefined;
}

function submittedIdList(formData: FormData, name: string): string[] {
  return formData.getAll(name).filter((value): value is string => typeof value === 'string');
}

function submittedJudgmentValues(formData: FormData): SubmittedJudgmentValues {
  return {
    advisorProposalTurnId: formText(formData, 'advisorProposalTurnId'),
    sourceRequirementId: formText(formData, 'sourceRequirementId'),
    tailoringSchemeId: formText(formData, 'tailoringSchemeId'),
    expectedContractDispositionJudgmentId: formText(
      formData,
      'expectedContractDispositionJudgmentId',
    ),
    expectedExecutionReadinessJudgmentId: formText(
      formData,
      'expectedExecutionReadinessJudgmentId',
    ),
    expectedResponsibilityAuthorityJudgmentId: formText(
      formData,
      'expectedResponsibilityAuthorityJudgmentId',
    ),
    applicability: formText(formData, 'applicability'),
    tailoringCodeId: formText(formData, 'tailoringCodeId'),
    contractRationale: formText(formData, 'contractRationale'),
    scopeBasisSessionClaimId: formText(formData, 'scopeBasisSessionClaimId'),
    implementationFact: formText(formData, 'implementationFact'),
    verificationFact: formText(formData, 'verificationFact'),
    evidenceFact: formText(formData, 'evidenceFact'),
    lifecycleTriggerDescription: formText(formData, 'lifecycleTriggerDescription'),
    lifecycleTriggerExpectedAt: formText(formData, 'lifecycleTriggerExpectedAt'),
    lifecycleTriggerSourceSessionClaimId: formText(
      formData,
      'lifecycleTriggerSourceSessionClaimId',
    ),
    externalDependency: formText(formData, 'externalDependency'),
    obligatedActor: formText(formData, 'obligatedActor'),
    performingOrganization: formText(formData, 'performingOrganization'),
    decisionAuthority: formText(formData, 'decisionAuthority'),
    supportingOrganization: formText(formData, 'supportingOrganization'),
    responsibilityExternalDependency: formText(formData, 'responsibilityExternalDependency'),
    responsibilityConfidence: formText(formData, 'responsibilityConfidence'),
    evidenceDocumentRevisionIds: submittedIdList(formData, 'evidenceDocumentRevisionIds'),
    openActionRecordIds: submittedIdList(formData, 'openActionRecordIds'),
    readinessBasisSessionClaimIds: submittedIdList(formData, 'readinessBasisSessionClaimIds'),
    responsibilityBasisSessionClaimIds: submittedIdList(
      formData,
      'responsibilityBasisSessionClaimIds',
    ),
  };
}

/**
 * Session creation carries only source selectors. The Phase 1 API derives the
 * one permitted engagement-pack revision server-side and refuses out-of-scope
 * source selections before it creates anything.
 */
export async function startAdjudicationSessionAction(
  _previous: StartSessionActionState,
  formData: FormData,
): Promise<StartSessionActionState> {
  const selection = TailoringMatrixQuerySchema.safeParse({
    projectId: formText(formData, 'projectId'),
    requirementSetId: formText(formData, 'requirementSetId'),
  });
  const sourceRequirementId = asId(formText(formData, 'sourceRequirementId'));

  if (!selection.success || !sourceRequirementId) {
    return { error: 'Choose a valid frozen requirement before starting a session.' };
  }

  try {
    const created = await createAdjudicationSession(await requireSessionToken(), {
      ...selection.data,
      engagementPackRevisionId: null,
      sourceRequirementId,
      sourceRequirementIds: [sourceRequirementId],
    });

    // Do not revalidate the list route here. Its start form owns the returned
    // `createdSessionId`; invalidating this dynamic route immediately replaces
    // that form with the freshly loaded no-candidate branch and loses the only
    // safe link to the session just created. The list is force-dynamic and is
    // therefore current on the next navigation.
    return { createdSessionId: created.id };
  } catch (error) {
    if (error instanceof ForgeOpsApiError) {
      return { error: error.message };
    }

    throw error;
  }
}

/**
 * Claims are immutable human context. This sends no user-controlled tenant or
 * authority fields; corrections are new claim revisions, never overwrites.
 */
export async function recordSessionClaimAction(
  _previous: SessionClaimActionState,
  formData: FormData,
): Promise<SessionClaimActionState> {
  const projectId = asId(formText(formData, 'projectId'));
  const sessionId = asId(formText(formData, 'sessionId'));
  const sourceRequirementId = asId(formText(formData, 'sourceRequirementId'));
  const kind = SessionClaimKindSchema.safeParse(formText(formData, 'kind'));
  const statement = requiredRawText(formText(formData, 'statement'), 8_000);
  const sourceLabel = optionalRawText(formText(formData, 'sourceLabel'), 300);
  const confidence = SessionClaimConfidenceSchema.safeParse(formText(formData, 'confidence'));
  const submitted = {
    submittedKind: formText(formData, 'kind'),
    submittedStatement: formText(formData, 'statement'),
    submittedSourceLabel: formText(formData, 'sourceLabel'),
    submittedConfidence: formText(formData, 'confidence'),
  };

  if (
    !projectId ||
    !sessionId ||
    !sourceRequirementId ||
    !kind.success ||
    statement === undefined ||
    sourceLabel === undefined ||
    !confidence.success
  ) {
    return {
      error: 'Provide a valid immutable claim statement and controlled claim values.',
      ...submitted,
    };
  }

  try {
    await recordAdjudicationSessionClaim(await requireSessionToken(), {
      projectId,
      adjudicationSessionId: sessionId,
      sourceRequirementId,
      kind: kind.data,
      statement,
      structuredValue: {},
      sourceLabel,
      sourceDocumentRevisionId: null,
      evidenceDocumentRevisionId: null,
      confidence: confidence.data,
      ownerPersonId: null,
      effectiveAt: null,
    });
    revalidatePath(adjudicationSessionPath(projectId, sessionId));

    return { recorded: true };
  } catch (error) {
    if (error instanceof ForgeOpsApiError) {
      return { error: error.message, ...submitted };
    }

    throw error;
  }
}

/**
 * The browser supplies only optional human context. The API captures the
 * source, claims, pack, and exact input snapshot before it calls the provider.
 */
export async function askAdjudicationAdvisorAction(
  _previous: AdvisorQuestionActionState,
  formData: FormData,
): Promise<AdvisorQuestionActionState> {
  const projectId = asId(formText(formData, 'projectId'));
  const sessionId = asId(formText(formData, 'sessionId'));
  const sourceRequirementId = asId(formText(formData, 'sourceRequirementId'));
  const humanQuestion = optionalRawText(formText(formData, 'humanQuestion'), 8_000);
  const additionalContext = optionalRawText(formText(formData, 'additionalContext'), 8_000);
  const retryOfAssistantRunId = asOptionalId(formText(formData, 'retryOfAssistantRunId'));

  if (
    !projectId ||
    !sessionId ||
    !sourceRequirementId ||
    humanQuestion === undefined ||
    additionalContext === undefined ||
    retryOfAssistantRunId === undefined
  ) {
    return { error: 'The advisor request includes an invalid reference or context value.' };
  }

  try {
    await askAdjudicationAdvisor(await requireSessionToken(), {
      projectId,
      adjudicationSessionId: sessionId,
      sourceRequirementId,
      humanQuestion,
      additionalContext,
      retryOfAssistantRunId,
    });
    revalidatePath(adjudicationSessionPath(projectId, sessionId));

    return { asked: true };
  } catch (error) {
    if (error instanceof ForgeOpsApiError) {
      return {
        error: error.message,
        submittedHumanQuestion: humanQuestion ?? '',
        submittedAdditionalContext: additionalContext ?? '',
      };
    }

    throw error;
  }
}

/** The answer is validated for presence, but never trimmed or rewritten. */
export async function answerAdjudicationAdvisorAction(
  _previous: AdvisorAnswerActionState,
  formData: FormData,
): Promise<AdvisorAnswerActionState> {
  const projectId = asId(formText(formData, 'projectId'));
  const sessionId = asId(formText(formData, 'sessionId'));
  const advisorQuestionTurnId = asId(formText(formData, 'advisorQuestionTurnId'));
  const answer = requiredRawText(formText(formData, 'answer'), 12_000);
  const retryOfAssistantRunId = asOptionalId(formText(formData, 'retryOfAssistantRunId'));

  if (
    !projectId ||
    !sessionId ||
    !advisorQuestionTurnId ||
    answer === undefined ||
    retryOfAssistantRunId === undefined
  ) {
    return {
      error: 'Provide a non-empty answer of no more than 12,000 characters.',
      submittedAnswerText: formText(formData, 'answer'),
    };
  }

  try {
    await answerAdjudicationAdvisor(await requireSessionToken(), {
      projectId,
      adjudicationSessionId: sessionId,
      advisorQuestionTurnId,
      answer,
      additionalContext: null,
      retryOfAssistantRunId,
    });
    revalidatePath(adjudicationSessionPath(projectId, sessionId));

    return { answered: true };
  } catch (error) {
    if (error instanceof ForgeOpsApiError) {
      return { error: error.message, submittedAnswerText: answer };
    }

    throw error;
  }
}

/**
 * A proposal retry never sends or creates another human answer. The API uses
 * the failed run's immutable snapshot and appends a new, linked model run.
 */
export async function retryAdjudicationAdvisorProposalAction(
  _previous: AdvisorProposalRetryActionState,
  formData: FormData,
): Promise<AdvisorProposalRetryActionState> {
  const projectId = asId(formText(formData, 'projectId'));
  const sessionId = asId(formText(formData, 'sessionId'));
  const retryOfAssistantRunId = asId(formText(formData, 'retryOfAssistantRunId'));

  if (!projectId || !sessionId || !retryOfAssistantRunId) {
    return { error: 'The failed proposal run is unavailable for retry.' };
  }

  try {
    await retryAdjudicationAdvisorProposal(await requireSessionToken(), {
      projectId,
      adjudicationSessionId: sessionId,
      retryOfAssistantRunId,
    });
    revalidatePath(adjudicationSessionPath(projectId, sessionId));

    return { retried: true };
  } catch (error) {
    if (error instanceof ForgeOpsApiError) {
      return { error: error.message };
    }

    throw error;
  }
}

/**
 * This is a human acceptance command, never a model disposition. The proposal
 * may prefill it, but it sends three independently editable fact sets; the API
 * atomically writes/supersedes the three native current judgments.
 */
export async function recordHumanJudgmentsAction(
  _previous: HumanJudgmentActionState,
  formData: FormData,
): Promise<HumanJudgmentActionState> {
  const submitted = submittedJudgmentValues(formData);
  const projectId = asId(formText(formData, 'projectId'));
  const sessionId = asId(formText(formData, 'sessionId'));
  const sourceRequirementId = asId(submitted.sourceRequirementId);
  const advisorProposalTurnId = asId(submitted.advisorProposalTurnId);
  const tailoringSchemeId = asId(submitted.tailoringSchemeId);
  const expectedContractDispositionJudgmentId = asOptionalId(
    submitted.expectedContractDispositionJudgmentId,
  );
  const expectedExecutionReadinessJudgmentId = asOptionalId(
    submitted.expectedExecutionReadinessJudgmentId,
  );
  const expectedResponsibilityAuthorityJudgmentId = asOptionalId(
    submitted.expectedResponsibilityAuthorityJudgmentId,
  );
  const scopeBasisSessionClaimId = asOptionalId(submitted.scopeBasisSessionClaimId);
  const contractRationale = optionalRawText(submitted.contractRationale, 12_000);
  const lifecycleTriggerDescription = optionalRawText(submitted.lifecycleTriggerDescription, 2_000);
  const lifecycleTriggerExpectedAt = asOptionalIsoDateTime(submitted.lifecycleTriggerExpectedAt);
  const lifecycleTriggerSourceSessionClaimId = asOptionalId(
    submitted.lifecycleTriggerSourceSessionClaimId,
  );
  const externalDependency = optionalRawText(submitted.externalDependency, 2_000);
  const obligatedActor = requiredRawText(submitted.obligatedActor, 300);
  const performingOrganization = requiredRawText(submitted.performingOrganization, 300);
  const decisionAuthority = requiredRawText(submitted.decisionAuthority, 300);
  const supportingOrganization = optionalRawText(submitted.supportingOrganization, 300);
  const responsibilityExternalDependency = optionalRawText(
    submitted.responsibilityExternalDependency,
    2_000,
  );
  const openActionRecordIds = formIdList(formData, 'openActionRecordIds');
  const evidenceDocumentRevisionIds = formIdList(formData, 'evidenceDocumentRevisionIds');
  const readinessBasisSessionClaimIds = formIdList(formData, 'readinessBasisSessionClaimIds');
  const responsibilityBasisSessionClaimIds = formIdList(
    formData,
    'responsibilityBasisSessionClaimIds',
  );

  const applicability = ApplicabilitySchema.safeParse(submitted.applicability);
  const implementationFact = AdjudicationImplementationFactSchema.safeParse(
    submitted.implementationFact,
  );
  const verificationFact = AdjudicationVerificationFactSchema.safeParse(submitted.verificationFact);
  const evidenceFact = AdjudicationEvidenceFactSchema.safeParse(submitted.evidenceFact);
  const responsibilityConfidence = SessionClaimConfidenceSchema.safeParse(
    submitted.responsibilityConfidence,
  );

  if (
    !projectId ||
    !sessionId ||
    !sourceRequirementId ||
    !advisorProposalTurnId ||
    !tailoringSchemeId ||
    expectedContractDispositionJudgmentId === undefined ||
    expectedExecutionReadinessJudgmentId === undefined ||
    expectedResponsibilityAuthorityJudgmentId === undefined ||
    scopeBasisSessionClaimId === undefined ||
    contractRationale === undefined ||
    lifecycleTriggerDescription === undefined ||
    lifecycleTriggerExpectedAt === undefined ||
    lifecycleTriggerSourceSessionClaimId === undefined ||
    externalDependency === undefined ||
    obligatedActor === undefined ||
    performingOrganization === undefined ||
    decisionAuthority === undefined ||
    supportingOrganization === undefined ||
    responsibilityExternalDependency === undefined ||
    openActionRecordIds === undefined ||
    evidenceDocumentRevisionIds === undefined ||
    readinessBasisSessionClaimIds === undefined ||
    responsibilityBasisSessionClaimIds === undefined ||
    !applicability.success ||
    !implementationFact.success ||
    !verificationFact.success ||
    !evidenceFact.success ||
    !responsibilityConfidence.success
  ) {
    return { error: 'The human judgment includes an invalid reference or value.', submitted };
  }

  if (
    lifecycleTriggerDescription === null &&
    (lifecycleTriggerExpectedAt !== null || lifecycleTriggerSourceSessionClaimId !== null)
  ) {
    return {
      error: 'A lifecycle trigger needs a description before it can carry timing or a basis claim.',
      submitted,
    };
  }

  if (applicability.data === 'NOT_APPLICABLE' && !scopeBasisSessionClaimId) {
    return {
      error: 'A not-applicable judgment must cite an approved scope-basis claim.',
      submitted,
    };
  }

  const request: AdjudicationJudgmentAcceptRequest = {
    projectId,
    adjudicationSessionId: sessionId,
    sourceRequirementId,
    advisorProposalTurnId,
    expectedCurrentJudgmentIds: {
      contractDisposition: expectedContractDispositionJudgmentId,
      executionReadiness: expectedExecutionReadinessJudgmentId,
      responsibilityAuthority: expectedResponsibilityAuthorityJudgmentId,
    },
    contractDisposition: {
      applicability: applicability.data,
      tailoringSchemeId,
      tailoringCodeId: submitted.tailoringCodeId.trim() === '' ? null : submitted.tailoringCodeId,
      rationale: contractRationale,
      scopeBasisSessionClaimId,
      evidenceDocumentRevisionIds,
    },
    executionReadiness: {
      implementationFact: implementationFact.data,
      verificationFact: verificationFact.data,
      evidenceFact: evidenceFact.data,
      lifecycleTrigger: lifecycleTriggerDescription
        ? {
            description: lifecycleTriggerDescription,
            expectedAt: lifecycleTriggerExpectedAt,
            sourceSessionClaimId: lifecycleTriggerSourceSessionClaimId,
          }
        : null,
      openActionRecordIds,
      externalDependency,
      basisSessionClaimIds: readinessBasisSessionClaimIds,
    },
    responsibilityAuthority: {
      obligatedActor,
      performingOrganization,
      decisionAuthority,
      supportingOrganization,
      externalDependency: responsibilityExternalDependency,
      confidence: responsibilityConfidence.data,
      basisSessionClaimIds: responsibilityBasisSessionClaimIds,
    },
  };

  try {
    await recordAdjudicationJudgments(await requireSessionToken(), request);
    revalidatePath(adjudicationSessionPath(projectId, sessionId));

    return { accepted: true };
  } catch (error) {
    if (error instanceof ForgeOpsApiError) {
      return { error: error.message, submitted };
    }

    throw error;
  }
}

/** Confirmation only links a human-created action to an existing WorkItem. */
export async function confirmActionWorkItemLinkAction(
  _previous: ActionConfirmationActionState,
  formData: FormData,
): Promise<ActionConfirmationActionState> {
  const projectId = asId(formText(formData, 'projectId'));
  const sessionId = asId(formText(formData, 'sessionId'));
  const actionRecordId = asId(formText(formData, 'actionRecordId'));
  const workItemId = asId(formText(formData, 'workItemId'));

  if (!projectId || !sessionId || !actionRecordId || !workItemId) {
    return { error: 'Choose a valid existing WorkItem to confirm this action link.' };
  }

  try {
    await confirmAdjudicationActionWorkItem(await requireSessionToken(), {
      projectId,
      adjudicationSessionId: sessionId,
      actionRecordId,
      workItemId,
    });
    revalidatePath(adjudicationSessionPath(projectId, sessionId));

    return { confirmed: true };
  } catch (error) {
    if (error instanceof ForgeOpsApiError) {
      return { error: error.message };
    }

    throw error;
  }
}
