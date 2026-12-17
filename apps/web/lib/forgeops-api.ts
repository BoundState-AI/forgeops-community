// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'server-only';

import {
  ApiErrorSchema,
  ApproveQualificationDeviationRequestSchema,
  ApplicationCaseDetailSchema,
  ApplicationCaseSchema,
  EvaluateFeedstockG1RequestSchema,
  EvaluateProcessG2RequestSchema,
  EvaluateQualificationG4RequestSchema,
  EvaluateReadinessG3RequestSchema,
  FeedstockPassportDetailSchema,
  FeedstockWorkbenchSchema,
  EvaluateTransferRequestSchema,
  IssueFeedstockPassportRequestSchema,
  IssueProcessDecisionPacketRequestSchema,
  IssueQualificationClaimRequestSchema,
  IssueTransferExportRequestSchema,
  IssueReadinessGoRequestSchema,
  ProcessAssuranceProcessWorkbenchSchema,
  ProcessEnvelopeDetailSchema,
  PromoteProcessEnvelopeRequestSchema,
  QualificationPackageDetailSchema,
  QualificationPackageListSchema,
  ReviewQualificationPackageRequestSchema,
  ReviewTestResultRequestSchema,
  ReviewTransferAssessmentRequestSchema,
  ReviewReadinessRequestSchema,
  ReadinessReviewDetailSchema,
  ReadinessReviewListSchema,
  TransferAssessmentDetailSchema,
  TestResultSchema,
  CreateApplicationCaseRequestSchema,
  CreateDocumentReviewCommentRequestSchema,
  CreateFeasibilityDispositionRequestSchema,
  CreateProcessAssuranceGapCommandSchema,
  EvaluateApplicationCaseG0RequestSchema,
  ExportFeasibilityArtifactRequestSchema,
  FreezeApplicationCaseRequestSchema,
  UpdateApplicationCaseRequestSchema,
  CreateDocumentReviewRequestSchema,
  DisposeDocumentReviewCommentRequestSchema,
  DocumentReviewListSchema,
  DocumentReviewSchema,
  AssistantDispositionSchema,
  AssistantRunSchema,
  AuthenticatedPrincipalSchema,
  DirectorySnapshotSchema,
  ExtractionEmptyAttestationSchema,
  ExtractionPromotionResultSchema,
  ExtractionReviewSchema,
  ExtractionRunWithCandidatesSchema,
  ExtractionRunPageSchema,
  GapSchema,
  DeploymentRevisionResponseSchema,
  GapWorkItemSchema,
  MatrixRevisionSchema,
  MatrixRowSchema,
  NarrativeDocumentDraftSchema,
  ProgramPortfolioSchema,
  RequirementCandidateDispositionSchema,
  RequirementCandidateSchema,
  RequirementSetSummarySchema,
  RoleAssignmentSchema,
  SearchPageSchema,
  TailoringApplicabilityApprovalSchema,
  TailoringApplicabilityRequestSchema,
  TailoringAssessmentSchema,
  TailoringEvidenceArtifactSchema,
  TailoringEvidenceSummarySchema,
  TailoringSchemeAdministrationSchema,
  WorkItemDetailSchema,
  WorkDependencyCreateRequestSchema,
  WorkDependencyListSchema,
  WorkDependencySchema,
  WorkItemDuplicateCandidateListSchema,
  WorkItemPageSchema,
  WorkItemSchema,
  WorkPriorityConflictListSchema,
  WorkPriorityConflictSchema,
  WorkPriorityConflictResolutionRequestSchema,
  ManagerWorkDashboardSchema,
  NotificationDigestSchema,
  NotificationPageSchema,
  NotificationQuerySchema,
  NotificationSchema,
  OperationalAnalysisResultSchema,
  PersonalWorkDashboardSchema,
  type ApplicationCase,
  type ApplicationCaseDetail,
  type AuthenticatedPrincipal,
  type CreateApplicationCaseRequest,
  type CreateFeasibilityDispositionRequest,
  type CreateProcessAssuranceGapCommand,
  type EvaluateApplicationCaseG0Request,
  type ExportFeasibilityArtifactRequest,
  type FreezeApplicationCaseRequest,
  type UpdateApplicationCaseRequest,
  type CreateDocumentReviewCommentRequest,
  type CreateDocumentReviewRequest,
  type DisposeDocumentReviewCommentRequest,
  type DocumentReview,
  type DocumentReviewList,
  type AssistantDisposition,
  type AssistantDispositionRequest,
  type AssistantRun,
  type AddHumanCandidateRequest,
  type DirectorySnapshot,
  type ExtractionEmptyAttestation,
  type ExtractionPromotionResult,
  type ExtractionReview,
  type ExtractionRunWithCandidates,
  type ExtractionRunPage,
  type RequestExtractionRunRequest,
  type Gap,
  type DeploymentRevisionResponse,
  type GapCloseRequest,
  type GapWorkItem,
  type GapWorkItemCreateRequest,
  type MatrixRevision,
  type MatrixRevisionArtifactFormat,
  type MatrixRow,
  type NarrativeDocumentDraft,
  type NarrativeDocumentKind,
  type NarrativeDocumentUpdateRequest,
  type ProgramPortfolio,
  type RecordCandidateDispositionRequest,
  type RequirementCandidate,
  type RequirementCandidateDisposition,
  type RequirementSetSummary,
  type SearchPage,
  type SearchQuery,
  type TailoringApplicabilityApproval,
  type TailoringApplicabilityRequest,
  type TailoringApplicabilityRequestInput,
  type TailoringAssessment,
  type TailoringAssessmentInput,
  type TailoringAssistantRequest,
  type TailoringEvidenceArtifact,
  type TailoringEvidenceCreateRequest,
  type TailoringEvidenceSummary,
  type TailoringMatrixQuery,
  type TailoringSchemeAdministration,
  type TailoringSchemeCreateRequest,
  type WorkItemCreateRequest,
  type WorkItemDuplicateCandidate,
  type WorkItemPage,
  type WorkItemTransitionRequest,
  type WorkItemUpdateRequest,
  type WorkItem,
  type WorkDependency,
  type WorkDependencyCreateRequest,
  type WorkDependencyList,
  type WorkPriorityConflict,
  type WorkPriorityConflictResolutionRequest,
  type ManagerWorkDashboard,
  type Notification,
  type NotificationDigest,
  type NotificationPage,
  type NotificationQuery,
  type OperationalAnalysisResult,
  type PersonalWorkDashboard,
  RelationshipListItemSchema,
  RelationshipSchema,
  RelationshipStateEventSchema,
  EvidenceRecordSchema,
  EvidenceBundleSchema,
  EvidenceBundleRevisionSchema,
  EvidenceBundleMemberSchema,
  EvidenceVerificationEventSchema,
  ConfigurationBaselineSchema,
  BaselineReproduceResultSchema,
  BaselineImpactBatchSchema,
  BaselineImpactItemSchema,
  type Relationship,
  type RelationshipListItem,
  type RelationshipCreateRequest,
  type RelationshipRetireRequest,
  type RelationshipStateEvent,
  type EvidenceRecord,
  type EvidenceBundle,
  type EvidenceBundleRevision,
  type EvidenceBundleMember,
  type EvidenceVerificationEvent,
  type EvidenceRecordCreateRequest,
  type EvidenceBundleCreateWithRevisionRequest,
  type EvidenceBundleRevisionCreateRequest,
  type EvidenceVerificationCreateRequest,
  type ConfigurationBaseline,
  type BaselineReproduceResult,
  type BaselineImpactBatch,
  type BaselineImpactItem,
  type BaselineCaptureRequest,
  type BaselineImpactEvaluationRequest,
  type BaselineListQuery,
  RequirementTraceSchema,
  TraceabilityGapSummarySchema,
  TraceabilityReportSchema,
  TraceabilityReportListItemSchema,
  type TraceRequest,
  type RequirementTrace,
  type TraceabilityGapSummary,
  type TraceabilityReport,
  type TraceabilityReportListItem,
  type TraceabilityReportArtifactFormat,
  DecisionSchema,
  DecisionDetailSchema,
  DecisionCreateRequestSchema,
  DecisionRevisionCreateRequestSchema,
  type Decision,
  type DecisionDetail,
  type DecisionCreateRequest,
  type DecisionRevisionCreateRequest,
  RiskSchema,
  RiskDetailSchema,
  RiskCreateRequestSchema,
  RiskRevisionCreateRequestSchema,
  type Risk,
  type RiskDetail,
  type RiskCreateRequest,
  type RiskRevisionCreateRequest,
} from '@forgeops/shared';

const apiOrigin =
  process.env['FORGEOPS_API_ORIGIN'] ??
  process.env['NEXT_PUBLIC_API_ORIGIN'] ??
  'http://localhost:4000';

/**
 * Carries the API's typed error code, not only its HTTP status. Without the
 * code, a triage form cannot tell a stale version from a missing field from an
 * unauthorized assignment — every one of them is a 4xx, and each needs a
 * different sentence in front of the person.
 */
export class ForgeOpsApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code: string = 'UNKNOWN',
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'ForgeOpsApiError';
  }
}

/**
 * Exact stored artifact bytes, deliberately kept separate from the JSON
 * transport helpers below. A browser reaches these through an authenticated
 * Next route handler, not by attempting to use the API-origin session cookie.
 */
export interface ForgeOpsBinaryResponse {
  content: Uint8Array;
  contentType: string | null;
  contentDisposition: string | null;
}

export async function apiRequest(
  path: string,
  sessionToken: string,
  init?: RequestInit,
): Promise<unknown> {
  const response = await fetch(`${apiOrigin}/api/v1${path}`, {
    ...init,
    cache: 'no-store',
    headers: {
      ...init?.headers,
      cookie: `forgeops_session=${sessionToken}`,
    },
  });

  if (!response.ok) {
    // The body is the API's one consistent error shape (packages/shared
    // errors.ts). Parse it when it is there and fall back to the status when
    // it is not, so a proxy error page cannot crash the caller.
    const parsed = ApiErrorSchema.safeParse(await response.json().catch(() => null));

    throw parsed.success
      ? new ForgeOpsApiError(
          response.status,
          parsed.data.message,
          parsed.data.code,
          parsed.data.details,
        )
      : new ForgeOpsApiError(response.status, `ForgeOps API returned ${response.status}.`);
  }

  if (response.status === 204) {
    return undefined;
  }

  return response.json() as Promise<unknown>;
}

/**
 * The API uses the same typed error envelope for file responses as JSON
 * responses. Do not ask apiRequest to parse an XLSX/DOCX response as JSON.
 */
export async function apiBinaryRequest(
  path: string,
  sessionToken: string,
): Promise<ForgeOpsBinaryResponse> {
  const response = await fetch(`${apiOrigin}/api/v1${path}`, {
    cache: 'no-store',
    headers: {
      cookie: `forgeops_session=${sessionToken}`,
    },
  });

  if (!response.ok) {
    const parsed = ApiErrorSchema.safeParse(await response.json().catch(() => null));

    throw parsed.success
      ? new ForgeOpsApiError(
          response.status,
          parsed.data.message,
          parsed.data.code,
          parsed.data.details,
        )
      : new ForgeOpsApiError(response.status, `ForgeOps API returned ${response.status}.`);
  }

  return {
    content: new Uint8Array(await response.arrayBuffer()),
    contentType: response.headers.get('content-type'),
    contentDisposition: response.headers.get('content-disposition'),
  };
}

export async function fetchPrincipal(sessionToken: string): Promise<AuthenticatedPrincipal> {
  return AuthenticatedPrincipalSchema.parse(await apiRequest('/auth/me', sessionToken));
}

export async function fetchApiDeployment(
  sessionToken: string,
  timeoutMs = 2_000,
): Promise<DeploymentRevisionResponse> {
  return DeploymentRevisionResponseSchema.parse(
    await apiRequest('/health/deployment', sessionToken, {
      signal: AbortSignal.timeout(timeoutMs),
    }),
  );
}

export async function fetchDirectory(sessionToken: string): Promise<DirectorySnapshot> {
  return DirectorySnapshotSchema.parse(await apiRequest('/directory', sessionToken));
}

export async function fetchProgramPortfolio(sessionToken: string): Promise<ProgramPortfolio> {
  return ProgramPortfolioSchema.parse(await apiRequest('/programs', sessionToken));
}

export async function createRoleAssignment(
  sessionToken: string,
  personId: string,
  roleId: string,
): Promise<void> {
  RoleAssignmentSchema.parse(
    await apiRequest('/directory/role-assignments', sessionToken, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        personId,
        roleId,
      }),
    }),
  );
}

export async function revokeSession(sessionToken: string): Promise<void> {
  await apiRequest('/auth/logout', sessionToken, {
    method: 'POST',
  });
}

function queryString(params: Record<string, string | number | boolean | undefined>): string {
  const search = new URLSearchParams();

  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) {
      search.set(key, String(value));
    }
  }

  const rendered = search.toString();

  return rendered ? `?${rendered}` : '';
}

/** M1.2 triage queue. */
export async function fetchWorkItemQueue(
  sessionToken: string,
  params: { awaitingTriage?: boolean; projectId?: string; limit?: number; offset?: number } = {},
): Promise<WorkItemPage> {
  return WorkItemPageSchema.parse(
    await apiRequest(`/work-items/queue${queryString(params)}`, sessionToken),
  );
}

/** M1.5c permission-filtered work search. */
export async function searchWork(sessionToken: string, query: SearchQuery): Promise<SearchPage> {
  return SearchPageSchema.parse(await apiRequest(`/search${queryString(query)}`, sessionToken));
}

/** M1.3b competing-priority queue. */
export async function fetchPriorityConflicts(
  sessionToken: string,
  state?: WorkPriorityConflict['state'],
): Promise<WorkPriorityConflict[]> {
  return WorkPriorityConflictListSchema.parse(
    await apiRequest(`/work-items/priority-conflicts${queryString({ state })}`, sessionToken),
  );
}

/** M1.3b manager acknowledgement or terminal resolution. */
export async function resolvePriorityConflict(
  sessionToken: string,
  conflictId: string,
  request: WorkPriorityConflictResolutionRequest,
): Promise<WorkPriorityConflict> {
  const parsed = WorkPriorityConflictResolutionRequestSchema.parse(request);

  return WorkPriorityConflictSchema.parse(
    await apiRequest(
      `/work-items/priority-conflicts/${encodeURIComponent(conflictId)}/resolution`,
      sessionToken,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(parsed),
      },
    ),
  );
}

/** M1.2 duplicate candidates — advisory, shown while the title is typed. */
export async function fetchDuplicateCandidates(
  sessionToken: string,
  title: string,
  projectId?: string,
): Promise<WorkItemDuplicateCandidate[]> {
  return WorkItemDuplicateCandidateListSchema.parse(
    await apiRequest(`/work-items/duplicates${queryString({ title, projectId })}`, sessionToken),
  );
}

/** M1.2 quick entry. */
export async function createWorkItem(
  sessionToken: string,
  request: WorkItemCreateRequest,
): Promise<WorkItem> {
  return WorkItemSchema.parse(
    await apiRequest('/work-items', sessionToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
    }),
  );
}

/**
 * The item as it stands now. Used to recover from a version conflict: the
 * person's entries are kept and re-aimed at the version that actually exists,
 * rather than being thrown away with an instruction to reload.
 */
export async function fetchWorkItem(sessionToken: string, workItemId: string): Promise<WorkItem> {
  const detail = WorkItemDetailSchema.parse(
    await apiRequest(`/work-items/${encodeURIComponent(workItemId)}`, sessionToken),
  );

  return detail.workItem;
}

/** M1.5a read-only personal dashboard. */
export async function fetchPersonalWorkDashboard(
  sessionToken: string,
): Promise<PersonalWorkDashboard> {
  return PersonalWorkDashboardSchema.parse(
    await apiRequest('/work-items/dashboard/personal', sessionToken),
  );
}

/** M1.5a manager dashboard; the API enforces the manager role boundary. */
export async function fetchManagerWorkDashboard(
  sessionToken: string,
): Promise<ManagerWorkDashboard> {
  return ManagerWorkDashboardSchema.parse(
    await apiRequest('/work-items/dashboard/manager', sessionToken),
  );
}

/** M3.4 manager operational analysis with openable source records. */
export async function fetchOperationalAnalysis(
  sessionToken: string,
): Promise<OperationalAnalysisResult> {
  return OperationalAnalysisResultSchema.parse(
    await apiRequest('/analysis/operational', sessionToken, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
      },
      body: JSON.stringify({}),
    }),
  );
}

/** M1.5b bounded in-app inbox. Delivery is durable and tenant-scoped. */
export async function fetchNotifications(
  sessionToken: string,
  params: Partial<NotificationQuery> = {},
): Promise<NotificationPage> {
  const parsed = NotificationQuerySchema.parse(params);
  return NotificationPageSchema.parse(
    await apiRequest(`/notifications${queryString(parsed)}`, sessionToken),
  );
}

/** M1.5b deterministic 24-hour digest over delivered in-app notifications. */
export async function fetchNotificationDigest(sessionToken: string): Promise<NotificationDigest> {
  return NotificationDigestSchema.parse(await apiRequest('/notifications/digest', sessionToken));
}

/** M1.5b read-state mutation, scoped to the authenticated recipient by the API. */
export async function markNotificationRead(
  sessionToken: string,
  notificationId: string,
): Promise<Notification> {
  return NotificationSchema.parse(
    await apiRequest(`/notifications/${encodeURIComponent(notificationId)}/read`, sessionToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    }),
  );
}

/** M2.2 version-bound review queue. */
export async function fetchDocumentReviews(sessionToken: string): Promise<DocumentReviewList> {
  return DocumentReviewListSchema.parse(await apiRequest('/document-reviews', sessionToken));
}

/** M2.2 opens one review against the current immutable document-revision version. */
export async function createDocumentReview(
  sessionToken: string,
  request: CreateDocumentReviewRequest,
): Promise<DocumentReview> {
  const parsed = CreateDocumentReviewRequestSchema.parse(request);
  return DocumentReviewSchema.parse(
    await apiRequest('/document-reviews', sessionToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(parsed),
    }),
  );
}

export async function submitDocumentReviewDecision(
  sessionToken: string,
  reviewId: string,
  request: {
    expectedReviewVersion: number;
    decision: 'APPROVE' | 'REQUEST_CHANGES';
    comment?: string | undefined;
  },
): Promise<DocumentReview> {
  return DocumentReviewSchema.parse(
    await apiRequest(`/document-reviews/${encodeURIComponent(reviewId)}/decisions`, sessionToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
    }),
  );
}

export async function addDocumentReviewComment(
  sessionToken: string,
  reviewId: string,
  request: CreateDocumentReviewCommentRequest,
): Promise<DocumentReview> {
  const parsed = CreateDocumentReviewCommentRequestSchema.parse(request);
  return DocumentReviewSchema.parse(
    await apiRequest(`/document-reviews/${encodeURIComponent(reviewId)}/comments`, sessionToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(parsed),
    }),
  );
}

export async function disposeDocumentReviewComment(
  sessionToken: string,
  reviewId: string,
  commentId: string,
  request: DisposeDocumentReviewCommentRequest,
): Promise<DocumentReview> {
  const parsed = DisposeDocumentReviewCommentRequestSchema.parse(request);
  return DocumentReviewSchema.parse(
    await apiRequest(
      `/document-reviews/${encodeURIComponent(reviewId)}/comments/${encodeURIComponent(commentId)}`,
      sessionToken,
      {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(parsed),
      },
    ),
  );
}

export async function fetchWorkItemDependencies(
  sessionToken: string,
  workItemId: string,
): Promise<WorkDependencyList> {
  return WorkDependencyListSchema.parse(
    await apiRequest(`/work-items/${encodeURIComponent(workItemId)}/dependencies`, sessionToken),
  );
}

export async function createWorkItemDependency(
  sessionToken: string,
  workItemId: string,
  request: WorkDependencyCreateRequest,
): Promise<WorkDependency> {
  const parsed = WorkDependencyCreateRequestSchema.parse(request);
  return WorkDependencySchema.parse(
    await apiRequest(`/work-items/${encodeURIComponent(workItemId)}/dependencies`, sessionToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(parsed),
    }),
  );
}

export async function deleteWorkItemDependency(
  sessionToken: string,
  workItemId: string,
  dependencyId: string,
): Promise<WorkDependency> {
  return WorkDependencySchema.parse(
    await apiRequest(
      `/work-items/${encodeURIComponent(workItemId)}/dependencies/${encodeURIComponent(dependencyId)}`,
      sessionToken,
      { method: 'DELETE' },
    ),
  );
}

/** Work items in one project, used to nominate typed gap closure actions. */
export async function fetchProjectWorkItems(
  sessionToken: string,
  projectId: string,
): Promise<WorkItem[]> {
  return WorkItemSchema.array().parse(
    await apiRequest(`/work-items${queryString({ projectId })}`, sessionToken),
  );
}

/** M1.2 triage: establish the fields triage owes before the item may move. */
export async function updateWorkItem(
  sessionToken: string,
  workItemId: string,
  request: WorkItemUpdateRequest,
): Promise<WorkItem> {
  return WorkItemSchema.parse(
    await apiRequest(`/work-items/${encodeURIComponent(workItemId)}`, sessionToken, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
    }),
  );
}

/**
 * M1.2 triage: the lifecycle move itself. The server owns whether it is
 * allowed — this only carries the request.
 */
export async function transitionWorkItem(
  sessionToken: string,
  workItemId: string,
  request: WorkItemTransitionRequest,
): Promise<WorkItem> {
  return WorkItemSchema.parse(
    await apiRequest(`/work-items/${encodeURIComponent(workItemId)}/transitions`, sessionToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
    }),
  );
}

/** T1's current assessment view for one project and one frozen requirement set. */
export async function fetchTailoringMatrix(
  sessionToken: string,
  query: TailoringMatrixQuery,
): Promise<MatrixRow[]> {
  return MatrixRowSchema.array().parse(
    await apiRequest(
      `/tailoring/projects/${encodeURIComponent(query.projectId)}/requirement-sets/${encodeURIComponent(query.requirementSetId)}/matrix`,
      sessionToken,
    ),
  );
}

/** Freeze one explicit matrix as a truthful report of its current status. */
export async function freezeMatrixRevision(
  sessionToken: string,
  projectId: string,
  requirementSetId: string,
): Promise<MatrixRevision> {
  return MatrixRevisionSchema.parse(
    await apiRequest(
      `/tailoring/projects/${encodeURIComponent(projectId)}/requirement-sets/${encodeURIComponent(requirementSetId)}/matrix-revisions`,
      sessionToken,
      { method: 'POST' },
    ),
  );
}

/** Stored reports for one explicitly selected project/corpus pair. */
export async function fetchMatrixRevisions(
  sessionToken: string,
  projectId: string,
  requirementSetId: string,
): Promise<MatrixRevision[]> {
  return MatrixRevisionSchema.array().parse(
    await apiRequest(
      `/tailoring/projects/${encodeURIComponent(projectId)}/requirement-sets/${encodeURIComponent(requirementSetId)}/matrix-revisions`,
      sessionToken,
    ),
  );
}

/** One immutable status report, looked up under the caller's organization. */
export async function fetchMatrixRevision(
  sessionToken: string,
  matrixRevisionId: string,
): Promise<MatrixRevision> {
  return MatrixRevisionSchema.parse(
    await apiRequest(
      `/tailoring/matrix-revisions/${encodeURIComponent(matrixRevisionId)}`,
      sessionToken,
    ),
  );
}

/** Exact bytes captured with a matrix revision; never re-rendered at download time. */
export async function fetchMatrixRevisionArtifact(
  sessionToken: string,
  matrixRevisionId: string,
  format: MatrixRevisionArtifactFormat,
): Promise<ForgeOpsBinaryResponse> {
  return apiBinaryRequest(
    `/tailoring/matrix-revisions/${encodeURIComponent(matrixRevisionId)}/artifacts/${encodeURIComponent(format)}`,
    sessionToken,
  );
}

/**
 * Retrieves the one narrative-document draft of the given kind for a frozen
 * report, or null when nobody has created it yet. The 404 is an ordinary
 * pre-authoring state for this surface, not a failure to surface.
 */
export async function fetchNarrativeDocumentDraft(
  sessionToken: string,
  matrixRevisionId: string,
  kind: NarrativeDocumentKind,
): Promise<NarrativeDocumentDraft | null> {
  try {
    return NarrativeDocumentDraftSchema.parse(
      await apiRequest(
        `/tailoring/matrix-revisions/${encodeURIComponent(matrixRevisionId)}/narrative-documents/${encodeURIComponent(kind)}`,
        sessionToken,
      ),
    );
  } catch (error) {
    if (error instanceof ForgeOpsApiError && error.status === 404) {
      return null;
    }

    throw error;
  }
}

/** Idempotently creates (or returns) the one editable draft of a kind for a frozen report. */
export async function createNarrativeDocumentDraft(
  sessionToken: string,
  matrixRevisionId: string,
  kind: NarrativeDocumentKind,
): Promise<NarrativeDocumentDraft> {
  return NarrativeDocumentDraftSchema.parse(
    await apiRequest(
      `/tailoring/matrix-revisions/${encodeURIComponent(matrixRevisionId)}/narrative-documents/${encodeURIComponent(kind)}`,
      sessionToken,
      { method: 'POST' },
    ),
  );
}

/** Saves human-authored narrative wording with optimistic version protection. */
export async function updateNarrativeDocumentDraft(
  sessionToken: string,
  narrativeDocumentDraftId: string,
  request: NarrativeDocumentUpdateRequest,
): Promise<NarrativeDocumentDraft> {
  return NarrativeDocumentDraftSchema.parse(
    await apiRequest(
      `/tailoring/narrative-documents/${encodeURIComponent(narrativeDocumentDraftId)}`,
      sessionToken,
      {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(request),
      },
    ),
  );
}

/** The stored, immutable DOCX artifact rendered for one committed draft version. */
export async function fetchNarrativeDocumentArtifact(
  sessionToken: string,
  narrativeDocumentDraftId: string,
  version: number,
): Promise<ForgeOpsBinaryResponse> {
  return apiBinaryRequest(
    `/tailoring/narrative-documents/${encodeURIComponent(narrativeDocumentDraftId)}/artifacts/${encodeURIComponent(String(version))}`,
    sessionToken,
  );
}

/**
 * Frozen source corpora available for an explicit project-context selection.
 * This does not infer or default a source set for the project.
 */
export async function fetchTailoringRequirementSets(
  sessionToken: string,
  projectId: string,
): Promise<RequirementSetSummary[]> {
  return RequirementSetSummarySchema.array().parse(
    await apiRequest(
      `/tailoring/projects/${encodeURIComponent(projectId)}/requirement-sets`,
      sessionToken,
    ),
  );
}

/** T5b: request extraction against a frozen canonical artifact. */
export async function requestExtractionRun(
  sessionToken: string,
  request: RequestExtractionRunRequest,
): Promise<ExtractionRunWithCandidates> {
  return ExtractionRunWithCandidatesSchema.parse(
    await apiRequest('/tailoring/extraction-runs', sessionToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
    }),
  );
}

/** Bounded, newest-first extraction history visible to the signed-in organization. */
export async function fetchExtractionRuns(
  sessionToken: string,
  query: { readonly limit?: number; readonly offset?: number } = {},
): Promise<ExtractionRunPage> {
  const parameters = new URLSearchParams();
  if (query.limit !== undefined) parameters.set('limit', String(query.limit));
  if (query.offset !== undefined) parameters.set('offset', String(query.offset));
  const suffix = parameters.size > 0 ? `?${parameters.toString()}` : '';

  return ExtractionRunPageSchema.parse(
    await apiRequest(`/tailoring/extraction-runs${suffix}`, sessionToken),
  );
}

/** T5b/T5c extraction run with admitted candidates. */
export async function fetchExtractionRun(
  sessionToken: string,
  extractionRunId: string,
): Promise<ExtractionRunWithCandidates> {
  return ExtractionRunWithCandidatesSchema.parse(
    await apiRequest(
      `/tailoring/extraction-runs/${encodeURIComponent(extractionRunId)}`,
      sessionToken,
    ),
  );
}

/** T5c review surface: candidates, latest dispositions, unresolved set. */
export async function fetchExtractionReview(
  sessionToken: string,
  extractionRunId: string,
): Promise<ExtractionReview> {
  return ExtractionReviewSchema.parse(
    await apiRequest(
      `/tailoring/extraction-runs/${encodeURIComponent(extractionRunId)}/review`,
      sessionToken,
    ),
  );
}

export async function recordCandidateDisposition(
  sessionToken: string,
  requirementCandidateId: string,
  request: RecordCandidateDispositionRequest,
): Promise<RequirementCandidateDisposition> {
  return RequirementCandidateDispositionSchema.parse(
    await apiRequest(
      `/tailoring/candidates/${encodeURIComponent(requirementCandidateId)}/dispositions`,
      sessionToken,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(request),
      },
    ),
  );
}

export async function addHumanExtractionCandidate(
  sessionToken: string,
  extractionRunId: string,
  request: AddHumanCandidateRequest,
): Promise<RequirementCandidate> {
  return RequirementCandidateSchema.parse(
    await apiRequest(
      `/tailoring/extraction-runs/${encodeURIComponent(extractionRunId)}/human-candidates`,
      sessionToken,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(request),
      },
    ),
  );
}

export async function promoteExtractionRun(
  sessionToken: string,
  extractionRunId: string,
): Promise<ExtractionPromotionResult> {
  return ExtractionPromotionResultSchema.parse(
    await apiRequest(
      `/tailoring/extraction-runs/${encodeURIComponent(extractionRunId)}/promote`,
      sessionToken,
      { method: 'POST' },
    ),
  );
}

export async function attestEmptyExtractionRun(
  sessionToken: string,
  extractionRunId: string,
  request: { rationale: string },
): Promise<ExtractionEmptyAttestation> {
  return ExtractionEmptyAttestationSchema.parse(
    await apiRequest(
      `/tailoring/extraction-runs/${encodeURIComponent(extractionRunId)}/attest-empty`,
      sessionToken,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(request),
      },
    ),
  );
}

/**
 * Records a new assessment or supersedes the one the page rendered. The API,
 * not this transport wrapper, owns who may make that decision and whether the
 * supplied predecessor is still current.
 */
export async function recordTailoringAssessment(
  sessionToken: string,
  request: TailoringAssessmentInput,
): Promise<TailoringAssessment> {
  return TailoringAssessmentSchema.parse(
    await apiRequest('/tailoring/assessments', sessionToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
    }),
  );
}

/**
 * The project's immutable tailoring vocabularies, including which one is
 * active. This remains a server-only transport helper: identity is carried by
 * the session cookie rather than by browser-supplied organization fields.
 */
export async function fetchTailoringSchemes(
  sessionToken: string,
  projectId: string,
): Promise<TailoringSchemeAdministration[]> {
  return TailoringSchemeAdministrationSchema.array().parse(
    await apiRequest(`/tailoring/projects/${encodeURIComponent(projectId)}/schemes`, sessionToken),
  );
}

/** Creates a new, immutable scheme and its code semantics together. */
export async function createTailoringScheme(
  sessionToken: string,
  request: TailoringSchemeCreateRequest,
): Promise<TailoringSchemeAdministration> {
  return TailoringSchemeAdministrationSchema.parse(
    await apiRequest('/tailoring/schemes', sessionToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
    }),
  );
}

/** Makes one previously-created immutable scheme the project's active vocabulary. */
export async function activateTailoringScheme(
  sessionToken: string,
  projectId: string,
  tailoringSchemeId: string,
): Promise<TailoringSchemeAdministration> {
  return TailoringSchemeAdministrationSchema.parse(
    await apiRequest(
      `/tailoring/projects/${encodeURIComponent(projectId)}/schemes/${encodeURIComponent(tailoringSchemeId)}/activate`,
      sessionToken,
      { method: 'POST' },
    ),
  );
}

/** Frozen project artifacts that can become assessment-bound evidence. */
export async function fetchTailoringEvidenceArtifacts(
  sessionToken: string,
): Promise<TailoringEvidenceArtifact[]> {
  return TailoringEvidenceArtifactSchema.array().parse(
    await apiRequest('/tailoring/evidence-artifacts', sessionToken),
  );
}

/** Adds one immutable evidence link to an existing authoritative assessment. */
export async function recordTailoringEvidence(
  sessionToken: string,
  tailoringAssessmentId: string,
  request: TailoringEvidenceCreateRequest,
): Promise<TailoringEvidenceSummary> {
  return TailoringEvidenceSummarySchema.parse(
    await apiRequest(
      `/tailoring/assessments/${encodeURIComponent(tailoringAssessmentId)}/evidence`,
      sessionToken,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(request),
      },
    ),
  );
}

/** All durable gaps for the selected project, including typed closure-action links. */
export async function fetchTailoringGaps(sessionToken: string, projectId: string): Promise<Gap[]> {
  return GapSchema.array().parse(
    await apiRequest(`/tailoring/projects/${encodeURIComponent(projectId)}/gaps`, sessionToken),
  );
}

/** Links a same-project work item as a typed closure action for an open gap. */
export async function linkGapClosureAction(
  sessionToken: string,
  gapId: string,
  request: GapWorkItemCreateRequest,
): Promise<GapWorkItem> {
  return GapWorkItemSchema.parse(
    await apiRequest(`/tailoring/gaps/${encodeURIComponent(gapId)}/closure-actions`, sessionToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
    }),
  );
}

/** Closes an open gap only after its typed actions and external acceptance satisfy policy. */
export async function closeTailoringGap(
  sessionToken: string,
  gapId: string,
  request: GapCloseRequest,
): Promise<Gap> {
  return GapSchema.parse(
    await apiRequest(`/tailoring/gaps/${encodeURIComponent(gapId)}/close`, sessionToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
    }),
  );
}

/**
 * Requests a non-authoritative, recorded assistant proposal for one matrix
 * requirement. The API constructs the model context from the identifiers; the
 * browser never sends source text, evidence contents, or tenant identity.
 */
export async function askTailoringAssistant(
  sessionToken: string,
  request: TailoringAssistantRequest,
): Promise<AssistantRun> {
  return AssistantRunSchema.parse(
    await apiRequest('/tailoring/assist', sessionToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
    }),
  );
}

/**
 * Records a human disposition of an existing proposal. The API remains the
 * authority for role gates, run ownership, optimistic assessment supersession,
 * and the atomic audit record.
 */
export async function recordAssistantDisposition(
  sessionToken: string,
  assistantRunId: string,
  request: AssistantDispositionRequest,
): Promise<AssistantDisposition> {
  return AssistantDispositionSchema.parse(
    await apiRequest(
      `/tailoring/assistant-runs/${encodeURIComponent(assistantRunId)}/disposition`,
      sessionToken,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(request),
      },
    ),
  );
}

/**
 * Creates a payload-bound NOT_APPLICABLE applicability request. The API
 * returns the request id that becomes the assessment id on approval.
 * Exact payload fields (project, requirement, scheme, code, rationale,
 * predecessor) are preserved verbatim.
 */
export async function createTailoringApplicabilityRequest(
  sessionToken: string,
  request: TailoringApplicabilityRequestInput,
): Promise<TailoringApplicabilityRequest> {
  return TailoringApplicabilityRequestSchema.parse(
    await apiRequest('/tailoring/applicability-requests', sessionToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
    }),
  );
}

/**
 * Approves a pending applicability request. The API is the authority;
 * self-approval returns a FORBIDDEN error from the transport layer.
 */
export async function approveTailoringApplicabilityRequest(
  sessionToken: string,
  requestId: string,
): Promise<TailoringApplicabilityApproval> {
  return TailoringApplicabilityApprovalSchema.parse(
    await apiRequest(
      `/tailoring/applicability-requests/${encodeURIComponent(requestId)}/approvals`,
      sessionToken,
      { method: 'POST' },
    ),
  );
}

/** M2.4: list relationships visible to the caller (canonical + projected inverses with pin-delta). */
export async function fetchRelationships(sessionToken: string): Promise<RelationshipListItem[]> {
  return RelationshipListItemSchema.array().parse(await apiRequest('/relationships', sessionToken));
}

/** M2.4: create a canonical relationship (server normalizes BLOCKED_BY). */
export async function createRelationship(
  sessionToken: string,
  request: RelationshipCreateRequest,
): Promise<Relationship> {
  return RelationshipSchema.parse(
    await apiRequest('/relationships', sessionToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
    }),
  );
}

/** M2.4: retire a relationship with rationale (append-only state event). */
export async function retireRelationship(
  sessionToken: string,
  relationshipId: string,
  request: RelationshipRetireRequest,
): Promise<RelationshipStateEvent> {
  return RelationshipStateEventSchema.parse(
    await apiRequest(`/relationships/${encodeURIComponent(relationshipId)}/retire`, sessionToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
    }),
  );
}

/** M2.4: list all evidence records for the caller's organization. */
export async function fetchEvidenceRecords(sessionToken: string): Promise<EvidenceRecord[]> {
  return EvidenceRecordSchema.array().parse(await apiRequest('/evidence/records', sessionToken));
}

/** M2.4: create an immutable EvidenceRecord. */
export async function createEvidenceRecord(
  sessionToken: string,
  request: EvidenceRecordCreateRequest,
): Promise<EvidenceRecord> {
  return EvidenceRecordSchema.parse(
    await apiRequest('/evidence/records', sessionToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
    }),
  );
}

/** M2.4: list all logical evidence bundles. */
export async function fetchEvidenceBundles(sessionToken: string): Promise<EvidenceBundle[]> {
  return EvidenceBundleSchema.array().parse(await apiRequest('/evidence/bundles', sessionToken));
}

/** M2.4: create a logical EvidenceBundle (no revision yet). */
export async function createEvidenceBundle(
  sessionToken: string,
  linked?: { linkedRequirementId?: string | null; linkedWorkItemId?: string | null },
): Promise<EvidenceBundle> {
  return EvidenceBundleSchema.parse(
    await apiRequest('/evidence/bundles', sessionToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(linked ?? {}),
    }),
  );
}

/** M2.4: create an immutable bundle revision with >=1 member and deterministic manifest hash. */
export async function createEvidenceBundleRevision(
  sessionToken: string,
  bundleId: string,
  request: EvidenceBundleRevisionCreateRequest,
): Promise<{ revision: EvidenceBundleRevision; members: EvidenceBundleMember[] }> {
  const body = await apiRequest(
    `/evidence/bundles/${encodeURIComponent(bundleId)}/revisions`,
    sessionToken,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
    },
  );
  return {
    revision: EvidenceBundleRevisionSchema.parse((body as { revision: unknown }).revision),
    members: EvidenceBundleMemberSchema.array().parse((body as { members: unknown }).members),
  };
}

/** M2.4: list revisions for a bundle (most recent first from API). */
export async function fetchEvidenceBundleRevisions(
  sessionToken: string,
  bundleId: string,
): Promise<EvidenceBundleRevision[]> {
  return EvidenceBundleRevisionSchema.array().parse(
    await apiRequest(`/evidence/bundles/${encodeURIComponent(bundleId)}/revisions`, sessionToken),
  );
}

/** M2.4: list members of a specific bundle revision. */
export async function fetchEvidenceBundleMembers(
  sessionToken: string,
  bundleRevisionId: string,
): Promise<EvidenceBundleMember[]> {
  return EvidenceBundleMemberSchema.array().parse(
    await apiRequest(
      `/evidence/bundle-revisions/${encodeURIComponent(bundleRevisionId)}/members`,
      sessionToken,
    ),
  );
}

export async function createEvidenceBundleWithRevision(
  sessionToken: string,
  request: EvidenceBundleCreateWithRevisionRequest,
): Promise<{
  bundle: EvidenceBundle;
  revision: EvidenceBundleRevision;
  members: EvidenceBundleMember[];
}> {
  const body = await apiRequest('/evidence/bundles/with-revision', sessionToken, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(request),
  });
  return {
    bundle: EvidenceBundleSchema.parse((body as { bundle: unknown }).bundle),
    revision: EvidenceBundleRevisionSchema.parse((body as { revision: unknown }).revision),
    members: EvidenceBundleMemberSchema.array().parse((body as { members: unknown }).members),
  };
}

export async function fetchEvidenceRecordVerifications(
  sessionToken: string,
  recordId: string,
): Promise<EvidenceVerificationEvent[]> {
  return EvidenceVerificationEventSchema.array().parse(
    await apiRequest(
      `/evidence/records/${encodeURIComponent(recordId)}/verifications`,
      sessionToken,
    ),
  );
}

export async function fetchEvidenceBundleRevisionVerifications(
  sessionToken: string,
  bundleRevisionId: string,
): Promise<EvidenceVerificationEvent[]> {
  return EvidenceVerificationEventSchema.array().parse(
    await apiRequest(
      `/evidence/bundle-revisions/${encodeURIComponent(bundleRevisionId)}/verifications`,
      sessionToken,
    ),
  );
}

/** M2.4: append a verification outcome to an EvidenceRecord. */
export async function verifyEvidenceRecord(
  sessionToken: string,
  recordId: string,
  request: EvidenceVerificationCreateRequest,
): Promise<EvidenceVerificationEvent> {
  return EvidenceVerificationEventSchema.parse(
    await apiRequest(`/evidence/records/${encodeURIComponent(recordId)}/verify`, sessionToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
    }),
  );
}

/** M2.4: append a verification outcome to an EvidenceBundleRevision. */
export async function verifyEvidenceBundleRevision(
  sessionToken: string,
  bundleRevisionId: string,
  request: EvidenceVerificationCreateRequest,
): Promise<EvidenceVerificationEvent> {
  return EvidenceVerificationEventSchema.parse(
    await apiRequest(
      `/evidence/bundle-revisions/${encodeURIComponent(bundleRevisionId)}/verify`,
      sessionToken,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(request),
      },
    ),
  );
}

/** M2.4: capture a configuration baseline for a project + requirement set. */
export async function captureBaseline(
  sessionToken: string,
  request: BaselineCaptureRequest,
): Promise<ConfigurationBaseline> {
  return ConfigurationBaselineSchema.parse(
    await apiRequest('/baselines', sessionToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
    }),
  );
}

export async function fetchOwnedBaselines(
  sessionToken: string,
  query: BaselineListQuery = {},
): Promise<ConfigurationBaseline[]> {
  return ConfigurationBaselineSchema.array().parse(
    await apiRequest(`/baselines${queryString(query)}`, sessionToken),
  );
}

/** M2.4: fetch a previously captured baseline. */
export async function fetchBaseline(
  sessionToken: string,
  baselineId: string,
): Promise<ConfigurationBaseline> {
  return ConfigurationBaselineSchema.parse(
    await apiRequest(`/baselines/${encodeURIComponent(baselineId)}`, sessionToken),
  );
}

/** M2.4: reproduce a baseline and report stored-hash validity + current match + delta. */
export async function reproduceBaseline(
  sessionToken: string,
  baselineId: string,
): Promise<BaselineReproduceResult> {
  return BaselineReproduceResultSchema.parse(
    await apiRequest(`/baselines/${encodeURIComponent(baselineId)}/reproduce`, sessionToken),
  );
}

/** M2.4: list impact batches recorded for a baseline. */
export async function fetchBaselineImpact(
  sessionToken: string,
  baselineId: string,
): Promise<BaselineImpactBatch[]> {
  return BaselineImpactBatchSchema.array().parse(
    await apiRequest(`/baselines/${encodeURIComponent(baselineId)}/impact`, sessionToken),
  );
}

/** M2.4: trigger bounded impact evaluation for a baseline. */
export async function evaluateBaselineImpact(
  sessionToken: string,
  baselineId: string,
  request: BaselineImpactEvaluationRequest,
): Promise<{ batch: BaselineImpactBatch; items: BaselineImpactItem[] }> {
  const body = await apiRequest(
    `/baselines/${encodeURIComponent(baselineId)}/impact/evaluate`,
    sessionToken,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
    },
  );
  return {
    batch: BaselineImpactBatchSchema.parse((body as { batch: unknown }).batch),
    items: BaselineImpactItemSchema.array().parse((body as { items: unknown }).items),
  };
}

/** M2.5: fetch one deterministic requirement trace for a project/set/requirement. */
export async function fetchRequirementTrace(
  sessionToken: string,
  request: TraceRequest,
): Promise<RequirementTrace> {
  const qs = new URLSearchParams({
    projectId: request.projectId,
    requirementSetId: request.requirementSetId,
    sourceRequirementId: request.sourceRequirementId,
  });
  return RequirementTraceSchema.parse(
    await apiRequest(`/traceability/trace?${qs.toString()}`, sessionToken),
  );
}

/** M2.5: list derived traceability gaps for the scope (counts + ids by code). */
export async function fetchTraceabilityGaps(
  sessionToken: string,
  scope: { projectId: string; requirementSetId: string },
): Promise<TraceabilityGapSummary> {
  const qs = new URLSearchParams({
    projectId: scope.projectId,
    requirementSetId: scope.requirementSetId,
  });
  return TraceabilityGapSummarySchema.parse(
    await apiRequest(`/traceability/gaps?${qs.toString()}`, sessionToken),
  );
}

/** M2.5: capture an immutable traceability report snapshot for the set. */
export async function captureTraceabilityReport(
  sessionToken: string,
  scope: { projectId: string; requirementSetId: string },
): Promise<TraceabilityReport> {
  return TraceabilityReportSchema.parse(
    await apiRequest('/traceability/reports', sessionToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(scope),
    }),
  );
}

/** M2.5: list captured reports for the scope (without full snapshot). */
export async function fetchTraceabilityReports(
  sessionToken: string,
  scope: { projectId: string; requirementSetId: string },
): Promise<TraceabilityReportListItem[]> {
  const qs = new URLSearchParams({
    projectId: scope.projectId,
    requirementSetId: scope.requirementSetId,
  });
  return TraceabilityReportListItemSchema.array().parse(
    await apiRequest(`/traceability/reports?${qs.toString()}`, sessionToken),
  );
}

/** M2.5: fetch a captured report with full snapshot. */
export async function fetchTraceabilityReport(
  sessionToken: string,
  reportId: string,
): Promise<TraceabilityReport> {
  return TraceabilityReportSchema.parse(
    await apiRequest(`/traceability/reports/${encodeURIComponent(reportId)}`, sessionToken),
  );
}

/** M2.5: exact bytes of a persisted traceability artifact; never regenerated. */
export async function fetchTraceabilityReportArtifact(
  sessionToken: string,
  reportId: string,
  format: TraceabilityReportArtifactFormat,
): Promise<ForgeOpsBinaryResponse> {
  return apiBinaryRequest(
    `/traceability/reports/${encodeURIComponent(reportId)}/artifacts/${encodeURIComponent(format)}`,
    sessionToken,
  );
}

/** M2.5: list decisions for a project. */
export async function fetchDecisions(sessionToken: string, projectId: string): Promise<Decision[]> {
  return DecisionSchema.array().parse(
    await apiRequest(`/decisions${queryString({ projectId })}`, sessionToken),
  );
}

/** M2.5: fetch one decision with history, alternatives, consulted, affected, and evidence links. */
export async function fetchDecision(
  sessionToken: string,
  decisionId: string,
): Promise<DecisionDetail> {
  return DecisionDetailSchema.parse(
    await apiRequest(`/decisions/${encodeURIComponent(decisionId)}`, sessionToken),
  );
}

/** M2.5: create a decision (root + revision 1). */
export async function createDecision(
  sessionToken: string,
  request: DecisionCreateRequest,
): Promise<DecisionDetail> {
  const parsed = DecisionCreateRequestSchema.parse(request);
  return DecisionDetailSchema.parse(
    await apiRequest('/decisions', sessionToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(parsed),
    }),
  );
}

/** M2.5: append a revision to an existing decision with exact expectedRevisionNumber + predecessor. */
export async function createDecisionRevision(
  sessionToken: string,
  decisionId: string,
  request: DecisionRevisionCreateRequest,
): Promise<DecisionDetail> {
  const parsed = DecisionRevisionCreateRequestSchema.parse(request);
  return DecisionDetailSchema.parse(
    await apiRequest(`/decisions/${encodeURIComponent(decisionId)}/revisions`, sessionToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(parsed),
    }),
  );
}

/** M2.5: list risks for a project. */
export async function fetchRisks(sessionToken: string, projectId: string): Promise<Risk[]> {
  return RiskSchema.array().parse(
    await apiRequest(`/risks${queryString({ projectId })}`, sessionToken),
  );
}

/** M2.5: fetch one risk with latest revision, history, mitigation, and evidence links. */
export async function fetchRisk(sessionToken: string, riskId: string): Promise<RiskDetail> {
  return RiskDetailSchema.parse(
    await apiRequest(`/risks/${encodeURIComponent(riskId)}`, sessionToken),
  );
}

/** M2.5: create a risk (root + revision 1, state OPEN). */
export async function createRisk(
  sessionToken: string,
  request: RiskCreateRequest,
): Promise<RiskDetail> {
  const parsed = RiskCreateRequestSchema.parse(request);
  return RiskDetailSchema.parse(
    await apiRequest('/risks', sessionToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(parsed),
    }),
  );
}

/** M2.5: append a revision to an existing risk with exact expectedRevisionNumber + predecessor. */
export async function createRiskRevision(
  sessionToken: string,
  riskId: string,
  request: RiskRevisionCreateRequest,
): Promise<RiskDetail> {
  const parsed = RiskRevisionCreateRequestSchema.parse(request);
  return RiskDetailSchema.parse(
    await apiRequest(`/risks/${encodeURIComponent(riskId)}/revisions`, sessionToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(parsed),
    }),
  );
}

function processAssuranceMutationHeaders(idempotencyKey: string): HeadersInit {
  return {
    'content-type': 'application/json',
    'Idempotency-Key': idempotencyKey,
  };
}

export async function fetchProcessAssurancePilots(
  sessionToken: string,
  projectId: string,
): Promise<{
  pilots: Array<{ id: string; projectId: string; displayKey: string }>;
  identities: unknown[];
}> {
  return (await apiRequest(
    `/process-assurance/projects/${encodeURIComponent(projectId)}/pilots`,
    sessionToken,
  )) as {
    pilots: Array<{ id: string; projectId: string; displayKey: string }>;
    identities: unknown[];
  };
}

export async function fetchProcessAssurancePilot(
  sessionToken: string,
  pilotId: string,
): Promise<{
  pilot: { id: string; projectId: string; displayKey: string; dataClassification: string };
  identities: Array<{ identityKey: string; designation: string }>;
}> {
  return (await apiRequest(
    `/process-assurance/pilots/${encodeURIComponent(pilotId)}`,
    sessionToken,
  )) as {
    pilot: { id: string; projectId: string; displayKey: string; dataClassification: string };
    identities: Array<{ identityKey: string; designation: string }>;
  };
}

export async function fetchProcessAssuranceCases(
  sessionToken: string,
  pilotId: string,
): Promise<ApplicationCase[]> {
  return ApplicationCaseSchema.array().parse(
    await apiRequest(
      `/process-assurance/pilots/${encodeURIComponent(pilotId)}/cases`,
      sessionToken,
    ),
  );
}

export async function fetchProcessAssuranceCase(
  sessionToken: string,
  caseId: string,
): Promise<ApplicationCaseDetail> {
  return ApplicationCaseDetailSchema.parse(
    await apiRequest(`/process-assurance/cases/${encodeURIComponent(caseId)}`, sessionToken),
  );
}

export async function createProcessAssuranceCase(
  sessionToken: string,
  request: CreateApplicationCaseRequest,
  idempotencyKey: string,
): Promise<ApplicationCase> {
  const parsed = CreateApplicationCaseRequestSchema.parse(request);
  return ApplicationCaseSchema.parse(
    await apiRequest('/process-assurance/cases', sessionToken, {
      method: 'POST',
      headers: processAssuranceMutationHeaders(idempotencyKey),
      body: JSON.stringify(parsed),
    }),
  );
}

export async function updateProcessAssuranceCase(
  sessionToken: string,
  caseId: string,
  request: UpdateApplicationCaseRequest,
  idempotencyKey: string,
): Promise<ApplicationCase> {
  const parsed = UpdateApplicationCaseRequestSchema.parse(request);
  return ApplicationCaseSchema.parse(
    await apiRequest(`/process-assurance/cases/${encodeURIComponent(caseId)}`, sessionToken, {
      method: 'PATCH',
      headers: processAssuranceMutationHeaders(idempotencyKey),
      body: JSON.stringify(parsed),
    }),
  );
}

export async function freezeProcessAssuranceCase(
  sessionToken: string,
  caseId: string,
  request: FreezeApplicationCaseRequest,
  idempotencyKey: string,
): Promise<ApplicationCase> {
  const parsed = FreezeApplicationCaseRequestSchema.parse(request);
  return ApplicationCaseSchema.parse(
    await apiRequest(
      `/process-assurance/cases/${encodeURIComponent(caseId)}/freeze`,
      sessionToken,
      {
        method: 'POST',
        headers: processAssuranceMutationHeaders(idempotencyKey),
        body: JSON.stringify(parsed),
      },
    ),
  );
}

export async function evaluateProcessAssuranceCaseG0(
  sessionToken: string,
  caseId: string,
  request: EvaluateApplicationCaseG0Request,
  idempotencyKey: string,
): Promise<ApplicationCaseDetail> {
  const parsed = EvaluateApplicationCaseG0RequestSchema.parse(request);
  return ApplicationCaseDetailSchema.parse(
    await apiRequest(`/process-assurance/cases/${encodeURIComponent(caseId)}/g0`, sessionToken, {
      method: 'POST',
      headers: processAssuranceMutationHeaders(idempotencyKey),
      body: JSON.stringify(parsed),
    }),
  );
}

export async function createProcessAssuranceDisposition(
  sessionToken: string,
  caseId: string,
  request: CreateFeasibilityDispositionRequest,
  idempotencyKey: string,
): Promise<ApplicationCaseDetail> {
  const parsed = CreateFeasibilityDispositionRequestSchema.parse(request);
  return ApplicationCaseDetailSchema.parse(
    await apiRequest(
      `/process-assurance/cases/${encodeURIComponent(caseId)}/dispositions`,
      sessionToken,
      {
        method: 'POST',
        headers: processAssuranceMutationHeaders(idempotencyKey),
        body: JSON.stringify(parsed),
      },
    ),
  );
}

export async function createProcessAssuranceGapCommand(
  sessionToken: string,
  caseId: string,
  request: CreateProcessAssuranceGapCommand,
  idempotencyKey: string,
): Promise<ApplicationCaseDetail> {
  const parsed = CreateProcessAssuranceGapCommandSchema.parse(request);
  return ApplicationCaseDetailSchema.parse(
    await apiRequest(`/process-assurance/cases/${encodeURIComponent(caseId)}/gaps`, sessionToken, {
      method: 'POST',
      headers: processAssuranceMutationHeaders(idempotencyKey),
      body: JSON.stringify(parsed),
    }),
  );
}

export async function fetchProcessAssuranceFeedstock(
  sessionToken: string,
  projectId: string,
  pilotId: string,
) {
  return FeedstockWorkbenchSchema.parse(
    await apiRequest(
      `/process-assurance/projects/${encodeURIComponent(projectId)}/pilots/${encodeURIComponent(pilotId)}/feedstock`,
      sessionToken,
    ),
  );
}

export async function fetchProcessAssurancePassport(sessionToken: string, passportId: string) {
  return FeedstockPassportDetailSchema.parse(
    await apiRequest(
      `/process-assurance/passports/${encodeURIComponent(passportId)}`,
      sessionToken,
    ),
  );
}

export async function fetchProcessAssuranceContainer(sessionToken: string, containerId: string) {
  return FeedstockPassportDetailSchema.parse(
    await apiRequest(
      `/process-assurance/containers/${encodeURIComponent(containerId)}`,
      sessionToken,
    ),
  );
}

export async function evaluateProcessAssuranceFeedstockG1(
  sessionToken: string,
  containerId: string,
  request: unknown,
  idempotencyKey: string,
) {
  const parsed = EvaluateFeedstockG1RequestSchema.parse(request);
  return FeedstockPassportDetailSchema.parse(
    await apiRequest(
      `/process-assurance/containers/${encodeURIComponent(containerId)}/g1`,
      sessionToken,
      {
        method: 'POST',
        headers: processAssuranceMutationHeaders(idempotencyKey),
        body: JSON.stringify(parsed),
      },
    ),
  );
}

export async function issueProcessAssuranceFeedstockPassport(
  sessionToken: string,
  request: unknown,
  idempotencyKey: string,
) {
  const parsed = IssueFeedstockPassportRequestSchema.parse(request);
  return FeedstockPassportDetailSchema.parse(
    await apiRequest('/process-assurance/passports', sessionToken, {
      method: 'POST',
      headers: processAssuranceMutationHeaders(idempotencyKey),
      body: JSON.stringify(parsed),
    }),
  );
}

export async function fetchProcessAssuranceProcess(
  sessionToken: string,
  projectId: string,
  pilotId: string,
) {
  return ProcessAssuranceProcessWorkbenchSchema.parse(
    await apiRequest(
      `/process-assurance/projects/${encodeURIComponent(projectId)}/pilots/${encodeURIComponent(pilotId)}/process`,
      sessionToken,
    ),
  );
}

export async function fetchProcessAssuranceTransfer(sessionToken: string, assessmentId: string) {
  return TransferAssessmentDetailSchema.parse(
    await apiRequest(
      `/process-assurance/transfers/${encodeURIComponent(assessmentId)}`,
      sessionToken,
    ),
  );
}

export async function evaluateProcessAssuranceTransfer(
  sessionToken: string,
  assessmentId: string,
  request: unknown,
  idempotencyKey: string,
) {
  const parsed = EvaluateTransferRequestSchema.parse(request);
  return TransferAssessmentDetailSchema.parse(
    await apiRequest(
      `/process-assurance/transfers/${encodeURIComponent(assessmentId)}/evaluate`,
      sessionToken,
      {
        method: 'POST',
        headers: processAssuranceMutationHeaders(idempotencyKey),
        body: JSON.stringify(parsed),
      },
    ),
  );
}

export async function reviewProcessAssuranceTransfer(
  sessionToken: string,
  assessmentId: string,
  request: unknown,
  idempotencyKey: string,
) {
  const parsed = ReviewTransferAssessmentRequestSchema.parse(request);
  return TransferAssessmentDetailSchema.parse(
    await apiRequest(
      `/process-assurance/transfers/${encodeURIComponent(assessmentId)}/review`,
      sessionToken,
      {
        method: 'POST',
        headers: processAssuranceMutationHeaders(idempotencyKey),
        body: JSON.stringify(parsed),
      },
    ),
  );
}

export async function reviewProcessAssuranceTestResult(
  sessionToken: string,
  resultId: string,
  request: unknown,
  idempotencyKey: string,
) {
  const parsed = ReviewTestResultRequestSchema.parse(request);
  return TestResultSchema.parse(
    await apiRequest(
      `/process-assurance/test-results/${encodeURIComponent(resultId)}/review`,
      sessionToken,
      {
        method: 'POST',
        headers: processAssuranceMutationHeaders(idempotencyKey),
        body: JSON.stringify(parsed),
      },
    ),
  );
}

export async function exportProcessAssuranceTransfer(
  sessionToken: string,
  assessmentId: string,
  request: unknown,
  idempotencyKey: string,
) {
  const parsed = IssueTransferExportRequestSchema.parse(request);
  return TransferAssessmentDetailSchema.parse(
    await apiRequest(
      `/process-assurance/transfers/${encodeURIComponent(assessmentId)}/export`,
      sessionToken,
      {
        method: 'POST',
        headers: processAssuranceMutationHeaders(idempotencyKey),
        body: JSON.stringify(parsed),
      },
    ),
  );
}

export async function fetchProcessAssuranceEnvelope(sessionToken: string, envelopeId: string) {
  return ProcessEnvelopeDetailSchema.parse(
    await apiRequest(
      `/process-assurance/envelopes/${encodeURIComponent(envelopeId)}`,
      sessionToken,
    ),
  );
}

export async function evaluateProcessAssuranceG2(
  sessionToken: string,
  envelopeId: string,
  request: unknown,
  idempotencyKey: string,
) {
  const parsed = EvaluateProcessG2RequestSchema.parse({
    ...(typeof request === 'object' && request !== null ? request : {}),
    envelopeId,
  });
  return ProcessEnvelopeDetailSchema.parse(
    await apiRequest(
      `/process-assurance/envelopes/${encodeURIComponent(envelopeId)}/g2`,
      sessionToken,
      {
        method: 'POST',
        headers: processAssuranceMutationHeaders(idempotencyKey),
        body: JSON.stringify(parsed),
      },
    ),
  );
}

export async function promoteProcessAssuranceEnvelope(
  sessionToken: string,
  envelopeId: string,
  request: unknown,
  idempotencyKey: string,
) {
  const parsed = PromoteProcessEnvelopeRequestSchema.parse(request);
  return ProcessEnvelopeDetailSchema.parse(
    await apiRequest(
      `/process-assurance/envelopes/${encodeURIComponent(envelopeId)}/promote`,
      sessionToken,
      {
        method: 'POST',
        headers: processAssuranceMutationHeaders(idempotencyKey),
        body: JSON.stringify(parsed),
      },
    ),
  );
}

export async function exportProcessAssuranceDecisionPacket(
  sessionToken: string,
  envelopeId: string,
  request: unknown,
  idempotencyKey: string,
) {
  const parsed = IssueProcessDecisionPacketRequestSchema.parse(request);
  return ProcessEnvelopeDetailSchema.parse(
    await apiRequest(
      `/process-assurance/envelopes/${encodeURIComponent(envelopeId)}/export`,
      sessionToken,
      {
        method: 'POST',
        headers: processAssuranceMutationHeaders(idempotencyKey),
        body: JSON.stringify(parsed),
      },
    ),
  );
}

export async function fetchProcessAssuranceReadinessReviews(
  sessionToken: string,
  projectId: string,
  pilotId: string,
) {
  return ReadinessReviewListSchema.parse(
    await apiRequest(
      `/process-assurance/projects/${encodeURIComponent(projectId)}/pilots/${encodeURIComponent(pilotId)}/readiness-reviews`,
      sessionToken,
    ),
  );
}

export async function fetchProcessAssuranceReadinessReview(sessionToken: string, reviewId: string) {
  return ReadinessReviewDetailSchema.parse(
    await apiRequest(
      `/process-assurance/readiness-reviews/${encodeURIComponent(reviewId)}`,
      sessionToken,
    ),
  );
}

export async function fetchProcessAssuranceReadinessArtifact(
  sessionToken: string,
  reviewId: string,
): Promise<ForgeOpsBinaryResponse> {
  return apiBinaryRequest(
    `/process-assurance/readiness-reviews/${encodeURIComponent(reviewId)}/export`,
    sessionToken,
  );
}

export async function reviewProcessAssuranceReadiness(
  sessionToken: string,
  reviewId: string,
  request: unknown,
  idempotencyKey: string,
) {
  const parsed = ReviewReadinessRequestSchema.parse(request);
  return ReadinessReviewDetailSchema.parse(
    await apiRequest(
      `/process-assurance/readiness-reviews/${encodeURIComponent(reviewId)}/review`,
      sessionToken,
      {
        method: 'POST',
        headers: processAssuranceMutationHeaders(idempotencyKey),
        body: JSON.stringify(parsed),
      },
    ),
  );
}

export async function evaluateProcessAssuranceReadinessG3(
  sessionToken: string,
  reviewId: string,
  request: unknown,
  idempotencyKey: string,
) {
  const parsed = EvaluateReadinessG3RequestSchema.parse(request);
  return ReadinessReviewDetailSchema.parse(
    await apiRequest(
      `/process-assurance/readiness-reviews/${encodeURIComponent(reviewId)}/g3`,
      sessionToken,
      {
        method: 'POST',
        headers: processAssuranceMutationHeaders(idempotencyKey),
        body: JSON.stringify(parsed),
      },
    ),
  );
}

export async function issueProcessAssuranceReadinessGo(
  sessionToken: string,
  reviewId: string,
  request: unknown,
  idempotencyKey: string,
) {
  const parsed = IssueReadinessGoRequestSchema.parse(request);
  return ReadinessReviewDetailSchema.parse(
    await apiRequest(
      `/process-assurance/readiness-reviews/${encodeURIComponent(reviewId)}/issue`,
      sessionToken,
      {
        method: 'POST',
        headers: processAssuranceMutationHeaders(idempotencyKey),
        body: JSON.stringify(parsed),
      },
    ),
  );
}

export async function fetchProcessAssuranceQualificationPackages(
  sessionToken: string,
  projectId: string,
  pilotId: string,
) {
  return QualificationPackageListSchema.parse(
    await apiRequest(
      `/process-assurance/projects/${encodeURIComponent(projectId)}/pilots/${encodeURIComponent(pilotId)}/qualification-packages`,
      sessionToken,
    ),
  );
}

export async function fetchProcessAssuranceQualificationPackage(
  sessionToken: string,
  packageId: string,
) {
  return QualificationPackageDetailSchema.parse(
    await apiRequest(
      `/process-assurance/qualification-packages/${encodeURIComponent(packageId)}`,
      sessionToken,
    ),
  );
}

export async function fetchProcessAssuranceQualificationArtifact(
  sessionToken: string,
  packageId: string,
): Promise<ForgeOpsBinaryResponse> {
  return apiBinaryRequest(
    `/process-assurance/qualification-packages/${encodeURIComponent(packageId)}/export`,
    sessionToken,
  );
}

export async function reviewProcessAssuranceQualification(
  sessionToken: string,
  packageId: string,
  request: unknown,
  idempotencyKey: string,
) {
  const parsed = ReviewQualificationPackageRequestSchema.parse(request);
  return QualificationPackageDetailSchema.parse(
    await apiRequest(
      `/process-assurance/qualification-packages/${encodeURIComponent(packageId)}/review`,
      sessionToken,
      {
        method: 'POST',
        headers: processAssuranceMutationHeaders(idempotencyKey),
        body: JSON.stringify(parsed),
      },
    ),
  );
}

export async function reviewProcessAssuranceQualificationDeviation(
  sessionToken: string,
  packageId: string,
  deviationId: string,
  request: unknown,
  idempotencyKey: string,
) {
  const parsed = ApproveQualificationDeviationRequestSchema.parse(request);
  return QualificationPackageDetailSchema.parse(
    await apiRequest(
      `/process-assurance/qualification-packages/${encodeURIComponent(packageId)}/deviations/${encodeURIComponent(deviationId)}/review`,
      sessionToken,
      {
        method: 'POST',
        headers: processAssuranceMutationHeaders(idempotencyKey),
        body: JSON.stringify(parsed),
      },
    ),
  );
}

export async function evaluateProcessAssuranceQualificationG4(
  sessionToken: string,
  packageId: string,
  request: unknown,
  idempotencyKey: string,
) {
  const parsed = EvaluateQualificationG4RequestSchema.parse(request);
  return QualificationPackageDetailSchema.parse(
    await apiRequest(
      `/process-assurance/qualification-packages/${encodeURIComponent(packageId)}/g4`,
      sessionToken,
      {
        method: 'POST',
        headers: processAssuranceMutationHeaders(idempotencyKey),
        body: JSON.stringify(parsed),
      },
    ),
  );
}

export async function issueProcessAssuranceQualificationClaim(
  sessionToken: string,
  packageId: string,
  request: unknown,
  idempotencyKey: string,
) {
  const parsed = IssueQualificationClaimRequestSchema.parse(request);
  return QualificationPackageDetailSchema.parse(
    await apiRequest(
      `/process-assurance/qualification-packages/${encodeURIComponent(packageId)}/issue`,
      sessionToken,
      {
        method: 'POST',
        headers: processAssuranceMutationHeaders(idempotencyKey),
        body: JSON.stringify(parsed),
      },
    ),
  );
}

export async function exportProcessAssuranceFeasibility(
  sessionToken: string,
  caseId: string,
  request: ExportFeasibilityArtifactRequest,
  idempotencyKey: string,
): Promise<ApplicationCaseDetail['artifacts'][number]> {
  const parsed = ExportFeasibilityArtifactRequestSchema.parse(request);
  return (await apiRequest(
    `/process-assurance/cases/${encodeURIComponent(caseId)}/export`,
    sessionToken,
    {
      method: 'POST',
      headers: processAssuranceMutationHeaders(idempotencyKey),
      body: JSON.stringify(parsed),
    },
  )) as ApplicationCaseDetail['artifacts'][number];
}
