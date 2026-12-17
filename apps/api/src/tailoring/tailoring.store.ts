// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type {
  Gap,
  GapCloseRequest,
  GapWorkItem,
  GapWorkItemCreateRequest,
  MatrixRevision,
  MatrixRevisionArtifact,
  MatrixRevisionArtifactFormat,
  MatrixRevisionFreezeRequest,
  MatrixRevisionListQuery,
  MatrixRow,
  NarrativeDocumentArtifact,
  NarrativeDocumentDraft,
  NarrativeDocumentKind,
  NarrativeDocumentUpdateRequest,
  ProjectScopeClaim,
  ProjectScopeClaimCreateRequest,
  RequirementImportResult,
  RequirementStatusAxisHistoryQuery,
  RequirementStatusAxisInput,
  RequirementStatusAxisRecord,
  RequirementSetSummary,
  SourceRequirement,
  TailoringAssessment,
  TailoringAssessmentInput,
  TailoringApplicabilityApproval,
  TailoringApplicabilityRequest,
  TailoringApplicabilityRequestInput,
  TailoringCodeDefinition,
  TailoringEvidenceArtifact,
  TailoringEvidenceCreateRequest,
  TailoringEvidenceSummary,
  TailoringMatrixQuery,
  TailoringSchemeAdministration,
  TailoringSchemeCreateRequest,
} from '@forgeops/shared';

import type { PlannedRequirement } from './requirement-import';

export const TAILORING_STORE = Symbol('TAILORING_STORE');

export interface ExistingRequirementSet {
  id: string;
  requirementCount: number;
}

export interface RequirementSetWrite {
  organizationId: string;
  documentRevisionId: string;
  sourceFileSha256: string;
  sourceFileName: string;
  importedByPersonId: string;
  /** The authenticated session that made the authoritative import. */
  actorSessionId: string | null;
  requirements: readonly PlannedRequirement[];
}

/**
 * The persisted command, after the service has validated the assessment and
 * bound its attribution to the authenticated principal.
 */
export interface TailoringAssessmentWrite {
  organizationId: string;
  actorPersonId: string;
  actorSessionId: string | null;
  assessment: TailoringAssessmentInput;
}

export interface RequirementStatusAxisWrite {
  organizationId: string;
  actorPersonId: string;
  actorSessionId: string | null;
  request: RequirementStatusAxisInput;
}

export interface TailoringSchemeWrite {
  organizationId: string;
  actorPersonId: string;
  actorSessionId: string | null;
  request: TailoringSchemeCreateRequest;
}

export interface TailoringSchemeActivationWrite {
  organizationId: string;
  actorPersonId: string;
  actorSessionId: string | null;
  projectId: string;
  tailoringSchemeId: string;
}

export interface ProjectScopeClaimWrite {
  organizationId: string;
  actorPersonId: string;
  actorSessionId: string | null;
  request: ProjectScopeClaimCreateRequest;
}

export interface TailoringEvidenceWrite {
  organizationId: string;
  actorPersonId: string;
  actorSessionId: string | null;
  tailoringAssessmentId: string;
  request: TailoringEvidenceCreateRequest;
}

export interface GapWorkItemWrite {
  organizationId: string;
  actorPersonId: string;
  actorSessionId: string | null;
  gapId: string;
  request: GapWorkItemCreateRequest;
}

export interface GapCloseWrite {
  organizationId: string;
  actorPersonId: string;
  actorSessionId: string | null;
  gapId: string;
  request: GapCloseRequest;
}

/** A freeze command carries selectors only; the database derives every report value. */
export interface MatrixRevisionFreezeWrite {
  organizationId: string;
  actorPersonId: string;
  actorSessionId: string | null;
  request: MatrixRevisionFreezeRequest;
}

/**
 * A stale predecessor is a normal optimistic-concurrency outcome, distinct
 * from a missing/cross-tenant matrix cell. The service owns the API error
 * vocabulary; the store reports the fact it observed.
 */
export type RecordTailoringAssessmentResult =
  | { kind: 'RECORDED'; assessment: TailoringAssessment }
  | { kind: 'NOT_FOUND' }
  /** The code was not selectable under the current active/historic vocabulary. */
  | { kind: 'CODE_UNAVAILABLE' }
  /** The supplied artifact was not an immutable, release-provenance evidence identity. */
  | { kind: 'EVIDENCE_UNAVAILABLE' }
  | { kind: 'CONTEXT_LIMIT_EXCEEDED' }
  | { kind: 'PREDECESSOR_CONFLICT'; currentAssessmentId: string | null }
  /** NOT_APPLICABLE requires an approved independent applicability request. */
  | { kind: 'NA_APPROVAL_REQUIRED' };

export type RecordRequirementStatusAxisResult =
  | { kind: 'RECORDED'; axis: RequirementStatusAxisRecord }
  | { kind: 'NOT_FOUND' }
  | { kind: 'PREDECESSOR_CONFLICT'; currentAxisVersionId: string | null };

export type ActivateTailoringSchemeResult =
  { kind: 'ACTIVATED'; scheme: TailoringSchemeAdministration } | { kind: 'NOT_FOUND' };

export type RecordTailoringEvidenceResult =
  | { kind: 'RECORDED'; evidence: TailoringEvidenceSummary }
  | { kind: 'NOT_FOUND' }
  | { kind: 'CONTEXT_LIMIT_EXCEEDED' };

export type LinkGapWorkItemResult =
  | { kind: 'LINKED'; link: GapWorkItem }
  | { kind: 'NOT_FOUND' }
  | {
      kind: 'NOT_LINKABLE';
      reason: 'GAP_NOT_OPEN' | 'WORK_ITEM_CANCELLED';
    };

export type CloseGapResult =
  { kind: 'CLOSED'; gap: Gap } | { kind: 'NOT_FOUND' } | { kind: 'NOT_CLOSABLE' };

export type FreezeMatrixRevisionResult =
  { kind: 'FROZEN'; revision: MatrixRevision } | { kind: 'NOT_FOUND' };

/** Stored bytes are returned only after the caller has passed export authorization. */
export interface MatrixRevisionArtifactDownload {
  artifact: MatrixRevisionArtifact;
  content: Uint8Array;
}

/** Opens the one human-authored draft of one kind over one frozen revision ([D-0051]). */
export interface NarrativeDocumentCreateWrite {
  organizationId: string;
  actorPersonId: string;
  actorSessionId: string | null;
  matrixRevisionId: string;
  kind: NarrativeDocumentKind;
}

export interface NarrativeDocumentUpdateWrite {
  organizationId: string;
  actorPersonId: string;
  actorSessionId: string | null;
  narrativeDocumentDraftId: string;
  request: NarrativeDocumentUpdateRequest;
}

export type CreateNarrativeDocumentDraftResult =
  | { kind: 'CREATED'; draft: NarrativeDocumentDraft }
  /** Create is idempotent: the one existing draft answers a repeat request. */
  | { kind: 'EXISTING'; draft: NarrativeDocumentDraft }
  | { kind: 'NOT_FOUND' };

export type UpdateNarrativeDocumentDraftResult =
  | { kind: 'UPDATED'; draft: NarrativeDocumentDraft }
  | { kind: 'NOT_FOUND' }
  | { kind: 'VERSION_CONFLICT'; currentVersion: number }
  /** The submitted content's discriminant differs from the draft's immutable kind. */
  | { kind: 'KIND_MISMATCH' }
  /** The content names a requirement or gap outside the frozen revision. */
  | { kind: 'INVALID_REFERENCE'; message: string };

/**
 * Exact stored DOCX bytes for one committed draft version. The draft's kind
 * rides along so a download can be named for the deliverable it is.
 */
export interface NarrativeDocumentArtifactDownload {
  artifact: NarrativeDocumentArtifact;
  kind: NarrativeDocumentKind;
  content: Uint8Array;
}

export interface TailoringStore {
  /**
   * The revision an import claims to be against, or `null` if it is not this
   * tenant's or does not exist.
   *
   * Returned rather than asserted so the service can refuse with its own error
   * shape. A store that throws domain errors makes the service's contract a
   * function of which store is installed.
   */
  findDocumentRevision(
    organizationId: string,
    documentRevisionId: string,
  ): Promise<{ id: string } | null>;

  /**
   * The set previously imported from these exact bytes against this exact
   * revision, if there is one.
   *
   * The idempotency probe. Content-addressed, so re-running an import is a
   * no-op rather than a duplicate matrix.
   */
  findRequirementSetByFileHash(
    organizationId: string,
    documentRevisionId: string,
    sourceFileSha256: string,
  ): Promise<ExistingRequirementSet | null>;

  /**
   * Writes the set, its requirements and the `ActivityEvent` in **one**
   * transaction (invariant 1).
   *
   * The parent links are resolved inside the write, because the ids they point
   * at do not exist until the rows do.
   */
  createRequirementSet(write: RequirementSetWrite): Promise<RequirementImportResult>;

  listRequirements(organizationId: string, requirementSetId: string): Promise<SourceRequirement[]>;

  /**
   * Frozen corpora visible in the selected project context. This lists choices;
   * it never selects a corpus implicitly for the project.
   */
  listRequirementSets(organizationId: string, projectId: string): Promise<RequirementSetSummary[]>;

  /**
   * The selected requirement set against one project. Both identifiers are
   * intentional: a project has no implicit relationship to a single source
   * revision, and guessing one would make a matrix nondeterministic.
   */
  matrix(organizationId: string, query: TailoringMatrixQuery): Promise<MatrixRow[]>;

  /** Current and historical decisions for one cell, oldest first. */
  assessmentHistory(
    organizationId: string,
    projectId: string,
    sourceRequirementId: string,
  ): Promise<TailoringAssessment[]>;

  /** Current and historical versions for one independent status axis, oldest first. */
  statusAxisHistory(
    organizationId: string,
    query: RequirementStatusAxisHistoryQuery,
  ): Promise<RequirementStatusAxisRecord[]>;

  /**
   * Create an immutable N/A applicability request.
   * Returns the server-assigned request id (the future assessment version token).
   * The caller must compute the canonical payload digest over the exact proposed N/A tuple.
   * Serializes the cell, binds predecessor, and validates scheme/code inside the transaction.
   */
  createApplicabilityRequest(write: {
    organizationId: string;
    actorPersonId: string;
    actorSessionId: string | null;
    request: TailoringApplicabilityRequestInput;
    payloadDigest: string;
  }): Promise<
    | { kind: 'CREATED'; request: TailoringApplicabilityRequest }
    | { kind: 'NOT_FOUND' }
    | { kind: 'PREDECESSOR_CONFLICT'; currentAssessmentId: string | null }
    | { kind: 'CODE_UNAVAILABLE' }
  >;

  /** Approve a request. Rejects self-approval, ineligible approvers, and duplicate approvals. */
  approveApplicabilityRequest(write: {
    organizationId: string;
    actorPersonId: string;
    actorSessionId: string | null;
    requestId: string;
  }): Promise<
    | { kind: 'APPROVED'; approval: TailoringApplicabilityApproval }
    | { kind: 'NOT_FOUND' }
    | { kind: 'SELF_APPROVAL' }
    | { kind: 'ALREADY_APPROVED' }
    | { kind: 'APPROVER_INELIGIBLE' }
  >;

  /** Load an approved request for a cell if present. */
  findApprovedApplicabilityRequest(
    organizationId: string,
    projectId: string,
    sourceRequirementId: string,
    requestId: string,
  ): Promise<{
    request: TailoringApplicabilityRequest;
    approval: TailoringApplicabilityApproval;
  } | null>;

  /** Retires the exact current axis version, then records its successor atomically. */
  recordStatusAxis(write: RequirementStatusAxisWrite): Promise<RecordRequirementStatusAxisResult>;

  /**
   * Retires the exact supplied current assessment, if any, then records its
   * successor and audit event in the same transaction.
   */
  recordAssessment(write: TailoringAssessmentWrite): Promise<RecordTailoringAssessmentResult>;

  /** Resolve immutable code semantics before a manual assessment is written. */
  findTailoringCode(
    organizationId: string,
    projectId: string,
    tailoringSchemeId: string,
    codeId: string,
  ): Promise<TailoringCodeDefinition | null>;

  listTailoringSchemes(
    organizationId: string,
    projectId: string,
  ): Promise<TailoringSchemeAdministration[]>;

  createTailoringScheme(write: TailoringSchemeWrite): Promise<TailoringSchemeAdministration | null>;

  activateTailoringScheme(
    write: TailoringSchemeActivationWrite,
  ): Promise<ActivateTailoringSchemeResult>;

  recordProjectScopeClaim(write: ProjectScopeClaimWrite): Promise<ProjectScopeClaim | null>;

  listEvidenceArtifacts(organizationId: string): Promise<TailoringEvidenceArtifact[]>;

  recordEvidence(write: TailoringEvidenceWrite): Promise<RecordTailoringEvidenceResult>;

  listGaps(organizationId: string, projectId: string): Promise<Gap[]>;

  linkGapWorkItem(write: GapWorkItemWrite): Promise<LinkGapWorkItemResult>;

  closeGap(write: GapCloseWrite): Promise<CloseGapResult>;

  /**
   * Materializes one explicit matrix under Repeatable Read, then inserts the
   * database-verified immutable report and its same-transaction audit event.
   */
  freezeMatrixRevision(write: MatrixRevisionFreezeWrite): Promise<FreezeMatrixRevisionResult>;

  listMatrixRevisions(
    organizationId: string,
    query: MatrixRevisionListQuery,
  ): Promise<MatrixRevision[]>;

  findMatrixRevision(
    organizationId: string,
    matrixRevisionId: string,
  ): Promise<MatrixRevision | null>;

  findMatrixRevisionArtifact(
    organizationId: string,
    matrixRevisionId: string,
    format: MatrixRevisionArtifactFormat,
  ): Promise<MatrixRevisionArtifactDownload | null>;

  /** The one draft of the requested kind over the frozen revision, if it exists. */
  findNarrativeDocumentDraft(
    organizationId: string,
    matrixRevisionId: string,
    kind: NarrativeDocumentKind,
  ): Promise<NarrativeDocumentDraft | null>;

  /**
   * Idempotently opens the draft at version 1 with its default content,
   * rendering the immutable DOCX and writing the `ActivityEvent` in the same
   * transaction (invariant 1).
   */
  createNarrativeDocumentDraft(
    write: NarrativeDocumentCreateWrite,
  ): Promise<CreateNarrativeDocumentDraftResult>;

  /**
   * Validates the optimistic version and every frozen-revision reference,
   * then advances the draft by exactly one version with its re-rendered DOCX
   * and audit event in one transaction. The frozen revision is never changed.
   */
  updateNarrativeDocumentDraft(
    write: NarrativeDocumentUpdateWrite,
  ): Promise<UpdateNarrativeDocumentDraftResult>;

  findNarrativeDocumentArtifact(
    organizationId: string,
    narrativeDocumentDraftId: string,
    version: number,
  ): Promise<NarrativeDocumentArtifactDownload | null>;
}
