// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type {
  AssistantDisposition,
  AssistantDispositionAction,
  AssistantRun,
  AssistantRunFailure,
  AssistantRunSummary,
  ProjectScopeClaim,
  TailoringAssessment,
  TailoringAssistantInput,
  TailoringAssistantProposal,
  TailoringEvidenceInput,
  TailoringEvidenceSummary,
  TailoringScheme,
} from '@forgeops/shared';

export const TAILORING_ASSISTANT_STORE = Symbol('TAILORING_ASSISTANT_STORE');

/** All source context is loaded inside the tenant-scoped store, never accepted from a browser. */
export type AssistantContextLoadResult =
  | {
      kind: 'FOUND';
      programId: string;
      requirement: TailoringAssistantInput['requirement'];
      currentAssessment: TailoringAssessment | null;
      tailoringScheme: TailoringScheme;
      scopeClaims: ProjectScopeClaim[];
      evidenceSummaries: TailoringEvidenceSummary[];
    }
  | { kind: 'NOT_FOUND' }
  | { kind: 'NO_ACTIVE_SCHEME' };

/**
 * The immutable input snapshot was valid when the service read it, but changed
 * before its short provenance transaction could commit. This is a normal
 * optimistic-concurrency outcome, not an internal server failure.
 */
export class AssistantContextConflictError extends Error {
  constructor() {
    super('The tailoring assistant context changed before the run could be committed.');
    this.name = 'AssistantContextConflictError';
  }
}

/** The request was rejected before durable work or a provider call was started. */
export class AssistantAdmissionError extends Error {
  constructor(readonly reason: 'PENDING_CELL_RUN' | 'ACTOR_RATE_LIMIT') {
    super('The tailoring assistant request exceeded an admission control.');
    this.name = 'AssistantAdmissionError';
  }
}

export interface AssistantRunCreate {
  id: string;
  organizationId: string;
  actorPersonId: string;
  actorSessionId: string | null;
  retryOfAssistantRunId: string | null;
  input: TailoringAssistantInput;
  inputSha256: string;
  model: string;
  reasoningLevel: 'high';
  promptTemplateVersion: string;
  requestedAt: Date;
}

export interface AssistantProposalWrite {
  organizationId: string;
  actorPersonId: string;
  actorSessionId: string | null;
  assistantRunId: string;
  proposal: TailoringAssistantProposal;
  outputSha256: string;
}

export interface AssistantFailureWrite {
  organizationId: string;
  actorPersonId: string;
  actorSessionId: string | null;
  assistantRunId: string;
  failure: AssistantRunFailure;
}

export interface AssistantDispositionWrite {
  organizationId: string;
  actorPersonId: string;
  actorSessionId: string | null;
  assistantRunId: string;
  action: AssistantDispositionAction;
  rejectionReason: string | null;
  assessment: {
    applicability: TailoringAssessment['applicability'];
    code: string | null;
    rationale: string | null;
  } | null;
  /**
   * Required when ACCEPT/EDIT_AND_ACCEPT yields NOT_APPLICABLE.
   * Must be the exact approved request id for this cell; never inferred.
   * Supply null (or omit) for APPLICABLE/UNDETERMINED and for REJECT.
   */
  applicabilityRequestId?: string | null;
  /** New evidence is authored with the human assessment, never by the model. */
  evidence: readonly TailoringEvidenceInput[];
}

export type RecordAssistantDispositionResult =
  | { kind: 'RECORDED'; disposition: AssistantDisposition }
  | { kind: 'NOT_FOUND' }
  | { kind: 'NOT_PROPOSED' }
  | { kind: 'ALREADY_DISPOSED' }
  /** A supplied human evidence artifact was not a durable evidence identity. */
  | { kind: 'EVIDENCE_UNAVAILABLE' }
  | { kind: 'CONTEXT_LIMIT_EXCEEDED' }
  | { kind: 'PREDECESSOR_CONFLICT'; currentAssessmentId: string | null }
  /** NOT_APPLICABLE from assistant requires an independent approved applicability request. */
  | { kind: 'NA_APPROVAL_REQUIRED' };

export interface TailoringAssistantStore {
  loadContext(
    organizationId: string,
    projectId: string,
    requirementSetId: string,
    sourceRequirementId: string,
  ): Promise<AssistantContextLoadResult>;

  /** Verify retry lineage without exposing cross-tenant run existence. */
  retryIsAvailable(
    organizationId: string,
    projectId: string,
    requirementSetId: string,
    sourceRequirementId: string,
    retryOfAssistantRunId: string,
  ): Promise<boolean>;

  /** Commits the immutable run and its request ActivityEvent before any model call. */
  createRun(write: AssistantRunCreate): Promise<AssistantRun>;

  /** Commit one terminal proposal/failure plus its event, after the model call. */
  recordProposal(write: AssistantProposalWrite): Promise<void>;
  recordFailure(write: AssistantFailureWrite): Promise<void>;

  /** Full reconstruction view, scoped in the query itself. */
  findRun(organizationId: string, assistantRunId: string): Promise<AssistantRun | null>;

  /** The matrix needs only the latest, redacted summary for each requirement. */
  latestRunSummaries(
    organizationId: string,
    projectId: string,
    requirementSetId: string,
    sourceRequirementIds: readonly string[],
  ): Promise<ReadonlyMap<string, AssistantRunSummary>>;

  /** Current project vocabulary for a manual assessment editor; no browser-supplied code is trusted. */
  activeTailoringScheme(organizationId: string, projectId: string): Promise<TailoringScheme | null>;

  /** Human adjudication: assessment/disposition/event are one transaction. */
  recordDisposition(write: AssistantDispositionWrite): Promise<RecordAssistantDispositionResult>;
}
