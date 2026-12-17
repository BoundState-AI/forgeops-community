// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';

import type {
  AuthenticatedPrincipal,
  Gap,
  GapWorkItem,
  MatrixRevision,
  MatrixRevisionArtifactFormat,
  MatrixRevisionListQuery,
  MatrixRow,
  NarrativeDocumentDraft,
  NarrativeDocumentKind,
  ProjectScopeClaim,
  RequirementImportEnvelope,
  RequirementImportResult,
  RequirementSetSummary,
  RequirementStatusAxisHistoryQuery,
  RequirementStatusAxisRecord,
  SourceRequirement,
  TailoringAssessment,
  TailoringAssessmentHistoryQuery,
  TailoringApplicabilityApproval,
  TailoringApplicabilityRequest,
  TailoringCodeDefinition,
  TailoringEvidenceArtifact,
  TailoringEvidenceSummary,
  TailoringMatrixQuery,
  TailoringSchemeAdministration,
} from '@forgeops/shared';
import { beforeEach, describe, expect, it } from 'vitest';

import { DEFAULT_POLICY_ENGINE, PolicyService } from '../policy/policy.service';
import { TailoringService } from './tailoring.service';
import type {
  ExistingRequirementSet,
  ActivateTailoringSchemeResult,
  CloseGapResult,
  FreezeMatrixRevisionResult,
  GapCloseWrite,
  GapWorkItemWrite,
  MatrixRevisionFreezeWrite,
  MatrixRevisionArtifactDownload,
  CreateNarrativeDocumentDraftResult,
  NarrativeDocumentArtifactDownload,
  NarrativeDocumentCreateWrite,
  NarrativeDocumentUpdateWrite,
  UpdateNarrativeDocumentDraftResult,
  LinkGapWorkItemResult,
  ProjectScopeClaimWrite,
  RecordTailoringAssessmentResult,
  RecordRequirementStatusAxisResult,
  RecordTailoringEvidenceResult,
  RequirementSetWrite,
  TailoringAssessmentWrite,
  RequirementStatusAxisWrite,
  TailoringEvidenceWrite,
  TailoringSchemeActivationWrite,
  TailoringSchemeWrite,
  TailoringStore,
} from './tailoring.store';

const ORG = '0190f000-0000-7000-8000-000000000001';
const OTHER_ORG = '0190f000-0000-7000-8000-0000000000b2';
const PERSON = '0190f000-0000-7000-8000-000000000021';
const REVISION = '0190f000-0000-7000-8000-0000000000d1';
const PROJECT = '0190f000-0000-7000-8000-000000000090';
const REQUIREMENT_SET = '0190f000-0000-7000-8000-000000000091';
const SOURCE_REQUIREMENT = '0190f000-0000-7000-8000-000000000092';
const ASSESSMENT = '0190f000-0000-7000-8000-000000000093';
const TAILORING_SCHEME = '0190f000-0000-7000-8000-000000000094';
const ARTIFACT_REVISION = '0190f000-0000-7000-8000-000000000095';
const EVIDENCE = '0190f000-0000-7000-8000-000000000096';
const GAP = '0190f000-0000-7000-8000-000000000097';
const WORK_ITEM = '0190f000-0000-7000-8000-000000000098';
const GAP_WORK_ITEM = '0190f000-0000-7000-8000-000000000099';
const SCOPE_CLAIM = '0190f000-0000-7000-8000-00000000009a';
const MATRIX_REVISION = '0190f000-0000-7000-8000-00000000009b';
const NARRATIVE_DOCUMENT = '0190f000-0000-7000-8000-00000000009c';
const NARRATIVE_DOCUMENT_ARTIFACT = '0190f000-0000-7000-8000-00000000009d';
const DIGEST = 'a'.repeat(64);

type ApplicabilityRequestWrite = Parameters<TailoringStore['createApplicabilityRequest']>[0];
type ApplicabilityRequestCreated = Extract<
  Awaited<ReturnType<TailoringStore['createApplicabilityRequest']>>,
  { kind: 'CREATED' }
>;
type ApplicabilityApprovalWrite = Parameters<TailoringStore['approveApplicabilityRequest']>[0];
type ApplicabilityApprovalCreated = Extract<
  Awaited<ReturnType<TailoringStore['approveApplicabilityRequest']>>,
  { kind: 'APPROVED' }
>;

function principal(roleKeys: string[] = ['DOCUMENT_CONTROLLER_ADMIN']): AuthenticatedPrincipal {
  return {
    organizationId: ORG,
    personId: PERSON,
    sessionId: '0190f000-0000-7000-8000-0000000000c1',
    roleKeys,
  } as AuthenticatedPrincipal;
}

/**
 * A recording fake rather than a mock library.
 *
 * The assertions that matter are about *what the service decided to write* —
 * that nothing is written on refusal, that a repeat import writes nothing at
 * all — and those are visible as calls that did or did not happen.
 */
class FakeTailoringStore implements TailoringStore {
  /** `${organizationId}:${documentRevisionId}` for every revision that exists. */
  readonly revisions = new Set<string>();
  /** `${organizationId}:${documentRevisionId}:${sha}` -> the set already imported. */
  readonly imports = new Map<string, ExistingRequirementSet>();
  writes: RequirementSetWrite[] = [];
  revisionLookups: { organizationId: string; documentRevisionId: string }[] = [];
  hashLookups: { organizationId: string; documentRevisionId: string; sha: string }[] = [];
  matrixRows: MatrixRow[] = [];
  matrixQueries: { organizationId: string; query: TailoringMatrixQuery }[] = [];
  requirementSetSummaries: RequirementSetSummary[] = [];
  requirementSetQueries: { organizationId: string; projectId: string }[] = [];
  historyRows: TailoringAssessment[] = [];
  historyQueries: { organizationId: string; query: TailoringAssessmentHistoryQuery }[] = [];
  statusAxisRows: RequirementStatusAxisRecord[] = [];
  statusAxisQueries: { organizationId: string; query: RequirementStatusAxisHistoryQuery }[] = [];
  statusAxisWrites: RequirementStatusAxisWrite[] = [];
  statusAxisResult: RecordRequirementStatusAxisResult = { kind: 'NOT_FOUND' };
  assessmentWrites: TailoringAssessmentWrite[] = [];
  assessmentResult: RecordTailoringAssessmentResult = { kind: 'NOT_FOUND' };
  tailoringCode: TailoringCodeDefinition | null = null;
  tailoringCodeLookups: {
    organizationId: string;
    projectId: string;
    tailoringSchemeId: string;
    codeId: string;
  }[] = [];
  tailoringSchemes: TailoringSchemeAdministration[] = [];
  tailoringSchemeQueries: { organizationId: string; projectId: string }[] = [];
  createdScheme: TailoringSchemeAdministration | null = null;
  tailoringSchemeWrites: TailoringSchemeWrite[] = [];
  activatedSchemeResult: ActivateTailoringSchemeResult = { kind: 'NOT_FOUND' };
  tailoringSchemeActivationWrites: TailoringSchemeActivationWrite[] = [];
  scopeClaim: ProjectScopeClaim | null = null;
  scopeClaimWrites: ProjectScopeClaimWrite[] = [];
  evidenceArtifacts: TailoringEvidenceArtifact[] = [];
  evidenceArtifactQueries: string[] = [];
  evidenceResult: RecordTailoringEvidenceResult = { kind: 'NOT_FOUND' };
  evidenceWrites: TailoringEvidenceWrite[] = [];
  gaps: Gap[] = [];
  gapQueries: { organizationId: string; projectId: string }[] = [];
  gapWorkItemResult: LinkGapWorkItemResult = { kind: 'NOT_FOUND' };
  gapWorkItemWrites: GapWorkItemWrite[] = [];
  closeGapResult: CloseGapResult = { kind: 'NOT_FOUND' };
  gapCloseWrites: GapCloseWrite[] = [];
  matrixRevisionResult: FreezeMatrixRevisionResult = { kind: 'NOT_FOUND' };
  matrixRevisionWrites: MatrixRevisionFreezeWrite[] = [];
  matrixRevisions: MatrixRevision[] = [];
  matrixRevisionListQueries: { organizationId: string; query: MatrixRevisionListQuery }[] = [];
  matrixRevisionLookups: { organizationId: string; matrixRevisionId: string }[] = [];
  matrixRevisionArtifacts: MatrixRevisionArtifactDownload[] = [];
  matrixRevisionArtifactQueries: {
    organizationId: string;
    matrixRevisionId: string;
    format: MatrixRevisionArtifactFormat;
  }[] = [];
  narrativeDocumentDrafts: NarrativeDocumentDraft[] = [];
  narrativeDocumentDraftQueries: {
    organizationId: string;
    matrixRevisionId: string;
    kind: NarrativeDocumentKind;
  }[] = [];
  narrativeDocumentCreateResult: CreateNarrativeDocumentDraftResult = { kind: 'NOT_FOUND' };
  narrativeDocumentCreateWrites: NarrativeDocumentCreateWrite[] = [];
  narrativeDocumentUpdateResult: UpdateNarrativeDocumentDraftResult = { kind: 'NOT_FOUND' };
  narrativeDocumentUpdateWrites: NarrativeDocumentUpdateWrite[] = [];
  narrativeDocumentArtifacts: NarrativeDocumentArtifactDownload[] = [];
  narrativeDocumentArtifactQueries: {
    organizationId: string;
    narrativeDocumentDraftId: string;
    version: number;
  }[] = [];
  applicabilityRequestWrites: ApplicabilityRequestWrite[] = [];
  applicabilityApprovalWrites: ApplicabilityApprovalWrite[] = [];
  applicabilityRequests: TailoringApplicabilityRequest[] = [];
  applicabilityApprovals: TailoringApplicabilityApproval[] = [];

  /**
   * Tenant-indexed, and every lookup honours all of its arguments.
   *
   * The first version returned a flag regardless of what it was asked, so a
   * service that passed the wrong organization id would have gone unnoticed —
   * the fake would have answered the same either way.
   */
  async findDocumentRevision(organizationId: string, documentRevisionId: string) {
    this.revisionLookups.push({ organizationId, documentRevisionId });

    return this.revisions.has(`${organizationId}:${documentRevisionId}`)
      ? { id: documentRevisionId }
      : null;
  }

  async findRequirementSetByFileHash(
    organizationId: string,
    documentRevisionId: string,
    sourceFileSha256: string,
  ): Promise<ExistingRequirementSet | null> {
    this.hashLookups.push({ organizationId, documentRevisionId, sha: sourceFileSha256 });

    return this.imports.get(`${organizationId}:${documentRevisionId}:${sourceFileSha256}`) ?? null;
  }

  async createRequirementSet(write: RequirementSetWrite): Promise<RequirementImportResult> {
    this.writes.push(write);
    return {
      accepted: true,
      documentRevisionId: write.documentRevisionId,
      sourceFileSha256: write.sourceFileSha256,
      importedCount: write.requirements.length,
      alreadyImported: false,
      problems: [],
    };
  }

  async listRequirements(): Promise<SourceRequirement[]> {
    return [];
  }

  async listRequirementSets(
    organizationId: string,
    projectId: string,
  ): Promise<RequirementSetSummary[]> {
    this.requirementSetQueries.push({ organizationId, projectId });
    return this.requirementSetSummaries;
  }

  async matrix(organizationId: string, query: TailoringMatrixQuery): Promise<MatrixRow[]> {
    this.matrixQueries.push({ organizationId, query });
    return this.matrixRows;
  }

  async assessmentHistory(
    organizationId: string,
    projectId: string,
    sourceRequirementId: string,
  ): Promise<TailoringAssessment[]> {
    this.historyQueries.push({
      organizationId,
      query: { projectId, sourceRequirementId },
    });
    return this.historyRows;
  }

  async recordAssessment(
    write: TailoringAssessmentWrite,
  ): Promise<RecordTailoringAssessmentResult> {
    this.assessmentWrites.push(write);
    return this.assessmentResult;
  }

  async statusAxisHistory(
    organizationId: string,
    query: RequirementStatusAxisHistoryQuery,
  ): Promise<RequirementStatusAxisRecord[]> {
    this.statusAxisQueries.push({ organizationId, query });
    return this.statusAxisRows;
  }

  async recordStatusAxis(
    write: RequirementStatusAxisWrite,
  ): Promise<RecordRequirementStatusAxisResult> {
    this.statusAxisWrites.push(write);
    return this.statusAxisResult;
  }

  async findTailoringCode(
    organizationId: string,
    projectId: string,
    tailoringSchemeId: string,
    codeId: string,
  ): Promise<TailoringCodeDefinition | null> {
    this.tailoringCodeLookups.push({ organizationId, projectId, tailoringSchemeId, codeId });
    return this.tailoringCode;
  }

  async listTailoringSchemes(
    organizationId: string,
    projectId: string,
  ): Promise<TailoringSchemeAdministration[]> {
    this.tailoringSchemeQueries.push({ organizationId, projectId });
    return this.tailoringSchemes;
  }

  async createTailoringScheme(
    write: TailoringSchemeWrite,
  ): Promise<TailoringSchemeAdministration | null> {
    this.tailoringSchemeWrites.push(write);
    return this.createdScheme;
  }

  async activateTailoringScheme(
    write: TailoringSchemeActivationWrite,
  ): Promise<ActivateTailoringSchemeResult> {
    this.tailoringSchemeActivationWrites.push(write);
    return this.activatedSchemeResult;
  }

  async recordProjectScopeClaim(write: ProjectScopeClaimWrite): Promise<ProjectScopeClaim | null> {
    this.scopeClaimWrites.push(write);
    return this.scopeClaim;
  }

  async listEvidenceArtifacts(organizationId: string): Promise<TailoringEvidenceArtifact[]> {
    this.evidenceArtifactQueries.push(organizationId);
    return this.evidenceArtifacts;
  }

  async recordEvidence(write: TailoringEvidenceWrite): Promise<RecordTailoringEvidenceResult> {
    this.evidenceWrites.push(write);
    return this.evidenceResult;
  }

  async listGaps(organizationId: string, projectId: string): Promise<Gap[]> {
    this.gapQueries.push({ organizationId, projectId });
    return this.gaps;
  }

  async linkGapWorkItem(write: GapWorkItemWrite): Promise<LinkGapWorkItemResult> {
    this.gapWorkItemWrites.push(write);
    return this.gapWorkItemResult;
  }

  async closeGap(write: GapCloseWrite): Promise<CloseGapResult> {
    this.gapCloseWrites.push(write);
    return this.closeGapResult;
  }

  async freezeMatrixRevision(
    write: MatrixRevisionFreezeWrite,
  ): Promise<FreezeMatrixRevisionResult> {
    this.matrixRevisionWrites.push(write);
    return this.matrixRevisionResult;
  }

  async listMatrixRevisions(
    organizationId: string,
    query: MatrixRevisionListQuery,
  ): Promise<MatrixRevision[]> {
    this.matrixRevisionListQueries.push({ organizationId, query });
    return this.matrixRevisions;
  }

  async findMatrixRevision(
    organizationId: string,
    matrixRevisionId: string,
  ): Promise<MatrixRevision | null> {
    this.matrixRevisionLookups.push({ organizationId, matrixRevisionId });
    return this.matrixRevisions.find((revision) => revision.id === matrixRevisionId) ?? null;
  }

  async findMatrixRevisionArtifact(
    organizationId: string,
    matrixRevisionId: string,
    format: MatrixRevisionArtifactFormat,
  ): Promise<MatrixRevisionArtifactDownload | null> {
    this.matrixRevisionArtifactQueries.push({ organizationId, matrixRevisionId, format });
    return (
      this.matrixRevisionArtifacts.find(
        (artifact) =>
          artifact.artifact.matrixRevisionId === matrixRevisionId &&
          artifact.artifact.format === format,
      ) ?? null
    );
  }

  async findNarrativeDocumentDraft(
    organizationId: string,
    matrixRevisionId: string,
    kind: NarrativeDocumentKind,
  ): Promise<NarrativeDocumentDraft | null> {
    this.narrativeDocumentDraftQueries.push({ organizationId, matrixRevisionId, kind });
    return (
      this.narrativeDocumentDrafts.find(
        (draft) => draft.matrixRevisionId === matrixRevisionId && draft.kind === kind,
      ) ?? null
    );
  }

  async createNarrativeDocumentDraft(
    write: NarrativeDocumentCreateWrite,
  ): Promise<CreateNarrativeDocumentDraftResult> {
    this.narrativeDocumentCreateWrites.push(write);
    return this.narrativeDocumentCreateResult;
  }

  async updateNarrativeDocumentDraft(
    write: NarrativeDocumentUpdateWrite,
  ): Promise<UpdateNarrativeDocumentDraftResult> {
    this.narrativeDocumentUpdateWrites.push(write);
    return this.narrativeDocumentUpdateResult;
  }

  async findNarrativeDocumentArtifact(
    organizationId: string,
    narrativeDocumentDraftId: string,
    version: number,
  ): Promise<NarrativeDocumentArtifactDownload | null> {
    this.narrativeDocumentArtifactQueries.push({
      organizationId,
      narrativeDocumentDraftId,
      version,
    });
    return (
      this.narrativeDocumentArtifacts.find(
        (artifact) =>
          artifact.artifact.narrativeDocumentDraftId === narrativeDocumentDraftId &&
          artifact.artifact.version === version,
      ) ?? null
    );
  }

  async createApplicabilityRequest(
    write: ApplicabilityRequestWrite,
  ): Promise<ApplicabilityRequestCreated> {
    this.applicabilityRequestWrites.push(write);
    const id = '0190f000-0000-7000-8000-00000000a001';
    const req = {
      id,
      organizationId: write.organizationId,
      projectId: write.request.projectId,
      sourceRequirementId: write.request.sourceRequirementId,
      proposedApplicability: 'NOT_APPLICABLE' as const,
      proposedTailoringSchemeId: write.request.tailoringSchemeId,
      proposedCode: write.request.code ?? null,
      proposedRationale: write.request.rationale,
      supersedesAssessmentId: write.request.supersedesAssessmentId,
      payloadDigest: write.payloadDigest,
      requesterPersonId: write.actorPersonId,
      requesterSessionId: write.actorSessionId,
      requestedAt: new Date().toISOString(),
    };
    this.applicabilityRequests.push(req);
    return { kind: 'CREATED', request: req };
  }

  async approveApplicabilityRequest(
    write: ApplicabilityApprovalWrite,
  ): Promise<ApplicabilityApprovalCreated> {
    this.applicabilityApprovalWrites.push(write);
    const approval = {
      id: '0190f000-0000-7000-8000-00000000a002',
      organizationId: write.organizationId,
      requestId: write.requestId,
      approverPersonId: write.actorPersonId,
      approverSessionId: write.actorSessionId,
      approvedAt: new Date().toISOString(),
    };
    this.applicabilityApprovals.push(approval);
    return { kind: 'APPROVED', approval };
  }

  async findApprovedApplicabilityRequest(
    organizationId: string,
    projectId: string,
    sourceRequirementId: string,
    requestId: string,
  ): Promise<{
    request: TailoringApplicabilityRequest;
    approval: TailoringApplicabilityApproval;
  } | null> {
    const req = this.applicabilityRequests.find(
      (request) =>
        request.id === requestId &&
        request.organizationId === organizationId &&
        request.projectId === projectId &&
        request.sourceRequirementId === sourceRequirementId,
    );
    const appr = this.applicabilityApprovals.find(
      (approval) => approval.requestId === requestId && approval.organizationId === organizationId,
    );
    if (req && appr) return { request: req, approval: appr };
    return null;
  }
}

function request(rows: unknown[]): RequirementImportEnvelope {
  return {
    documentRevisionId: REVISION,
    sourceFileSha256: DIGEST,
    sourceFileName: 'synthetic.csv',
    rows,
  };
}

function assessmentRequest(overrides: Record<string, unknown> = {}) {
  return {
    projectId: PROJECT,
    sourceRequirementId: SOURCE_REQUIREMENT,
    applicability: 'UNDETERMINED',
    tailoringSchemeId: null,
    code: null,
    rationale: null,
    supersedesAssessmentId: null,
    ...overrides,
  };
}

function recordedAssessment(): TailoringAssessment {
  return {
    id: ASSESSMENT,
    organizationId: ORG,
    projectId: PROJECT,
    sourceRequirementId: SOURCE_REQUIREMENT,
    applicability: 'UNDETERMINED',
    tailoringSchemeId: null,
    code: null,
    rationale: null,
    adjudicatedByPersonId: PERSON,
    adjudicatedAt: '2026-08-02T12:00:00.000Z',
    supersedesAssessmentId: null,
    supersededAt: null,
    applicabilityRequestId: null,
    assistantRunId: null,
    assistantProposalId: null,
  };
}

function tailoringCode(overrides: Partial<TailoringCodeDefinition> = {}): TailoringCodeDefinition {
  return {
    id: 'GAP',
    label: 'Gap remains',
    definition: 'The requirement remains open and must be closed through a work item.',
    requiresRationale: true,
    requiresEvidence: false,
    countsAsGap: true,
    requiresExternalAcceptance: false,
    isTerminal: false,
    ...overrides,
  };
}

function tailoringScheme(
  overrides: Partial<TailoringSchemeAdministration> = {},
): TailoringSchemeAdministration {
  return {
    id: TAILORING_SCHEME,
    projectId: PROJECT,
    name: 'Operational tailoring',
    description: 'Semantics used in T3 service tests.',
    codes: [tailoringCode()],
    isActive: true,
    createdAt: '2026-08-03T12:00:00.000Z',
    ...overrides,
  };
}

function scopeClaim(): ProjectScopeClaim {
  return {
    id: SCOPE_CLAIM,
    projectId: PROJECT,
    sourceRequirementId: SOURCE_REQUIREMENT,
    statement: 'The project operates the cited production line.',
    sourceLabel: 'Scope definition',
  };
}

function evidenceArtifact(): TailoringEvidenceArtifact {
  return {
    id: ARTIFACT_REVISION,
    documentNumber: 'PROC-001',
    documentTitle: 'Qualification procedure',
    revisionLabel: 'A',
    contentHashAlgorithm: 'SHA-256',
    contentHashDigest: DIGEST,
  };
}

function evidenceSummary(): TailoringEvidenceSummary {
  return {
    id: EVIDENCE,
    projectId: PROJECT,
    sourceRequirementId: SOURCE_REQUIREMENT,
    tailoringAssessmentId: ASSESSMENT,
    artifactDocumentRevisionId: ARTIFACT_REVISION,
    summary: 'Procedure section 4 records the completed qualification.',
    sourceLabel: 'PROC-001 section 4',
  };
}

function gapWorkItem(): GapWorkItem {
  return {
    id: GAP_WORK_ITEM,
    gapId: GAP,
    workItemId: WORK_ITEM,
    linkType: 'CLOSURE_ACTION',
    createdAt: '2026-08-03T12:00:00.000Z',
  };
}

function gap(overrides: Partial<Gap> = {}): Gap {
  return {
    id: GAP,
    organizationId: ORG,
    projectId: PROJECT,
    sourceRequirementId: SOURCE_REQUIREMENT,
    tailoringAssessmentId: ASSESSMENT,
    condition: 'Qualification evidence is not yet complete.',
    requiresExternalAcceptance: false,
    state: 'OPEN',
    supersedesGapId: null,
    supersededAt: null,
    closedAt: null,
    closedByPersonId: null,
    closureRationale: null,
    externalAcceptanceReference: null,
    externalAcceptedAt: null,
    createdAt: '2026-08-03T12:00:00.000Z',
    closureActions: [],
    ...overrides,
  };
}

function matrixRevision(overrides: Partial<MatrixRevision> = {}): MatrixRevision {
  return {
    id: MATRIX_REVISION,
    organizationId: ORG,
    projectId: PROJECT,
    requirementSetId: REQUIREMENT_SET,
    sourceDocumentRevisionId: REVISION,
    snapshotFormatVersion: 'forgeops.matrix-revision/v1',
    snapshot: {
      format: 'forgeops.matrix-revision/v1',
      context: {
        organizationId: ORG,
        program: { id: REVISION, name: 'Synthetic program' },
        project: { id: PROJECT, name: 'Synthetic project' },
        requirementSet: {
          id: REQUIREMENT_SET,
          sourceFileSha256: DIGEST,
          sourceFileName: 'synthetic.csv',
          requirementCount: 0,
          importedAt: '2026-08-04T12:00:00.000Z',
        },
        sourceDocumentRevision: {
          id: REVISION,
          document: { id: ARTIFACT_REVISION, documentNumber: 'SPEC-001', title: 'Source' },
          revisionLabel: 'A',
          state: 'RELEASED',
          releasedAt: '2026-08-04T12:00:00.000Z',
          contentHashAlgorithm: 'SHA-256',
          contentHashDigest: DIGEST,
        },
      },
      requirements: [],
    },
    snapshotSha256: DIGEST,
    capturedByPersonId: PERSON,
    capturedAt: '2026-08-04T12:00:00.000Z',
    artifacts: [],
    ...overrides,
  };
}

function narrativeDocumentDraft(
  overrides: Partial<NarrativeDocumentDraft> = {},
): NarrativeDocumentDraft {
  return {
    id: NARRATIVE_DOCUMENT,
    organizationId: ORG,
    matrixRevisionId: MATRIX_REVISION,
    kind: 'IMPLEMENTATION_GUIDE',
    version: 1,
    content: {
      kind: 'IMPLEMENTATION_GUIDE',
      title: 'Requirement implementation guide',
      purpose: null,
      translationRules: null,
      requirementNarratives: [],
    },
    createdByPersonId: PERSON,
    createdAt: '2026-08-07T12:00:00.000Z',
    updatedByPersonId: PERSON,
    updatedAt: '2026-08-07T12:00:00.000Z',
    artifacts: [
      {
        id: NARRATIVE_DOCUMENT_ARTIFACT,
        narrativeDocumentDraftId: NARRATIVE_DOCUMENT,
        version: 1,
        format: 'DOCX',
        contentSha256: DIGEST,
        rendererVersion: 'forgeops.narrative-documents/v1',
        createdAt: '2026-08-07T12:00:00.000Z',
      },
    ],
    ...overrides,
  };
}

let store: FakeTailoringStore;
let service: TailoringService;

beforeEach(() => {
  store = new FakeTailoringStore();
  store.revisions.add(`${ORG}:${REVISION}`);
  // The real engine, not a stub. A stubbed policy would make every
  // authorization assertion below a test of the stub.
  service = new TailoringService(store, new PolicyService(DEFAULT_POLICY_ENGINE));
});

describe('T1: importing requires document-control authority', () => {
  it('refuses an ordinary member', async () => {
    // Importing establishes what a project is assessed against. A wrong or
    // partial import is not visibly wrong afterwards — the matrix simply is not
    // the matrix anybody checked — so it is a document-control act.
    // ForbiddenException, not ForgeOpsError: authorization refusals come from
    // the central policy service, which is the point — a module that minted its
    // own refusal would be deciding for itself.
    await expect(
      service.importRequirements(principal(['TECHNICIAN_OPERATOR']), request([])),
    ).rejects.toThrow(/not permitted/i);
  });

  it('refuses before touching the store at all', async () => {
    // Authorization precedes existence checks, so an unauthorized caller cannot
    // learn whether a revision exists from which error they get.
    await expect(
      service.importRequirements(principal(['TECHNICIAN_OPERATOR']), request([])),
    ).rejects.toThrow();

    expect(store.revisionLookups).toEqual([]);
    expect(store.writes).toEqual([]);
  });

  it('admits a document controller and a quality engineer', async () => {
    for (const role of ['DOCUMENT_CONTROLLER_ADMIN', 'QUALITY_ENGINEER']) {
      const result = await service.importRequirements(
        principal([role]),
        request([{ sourceTag: '1', verbatimText: 'The part shall be marked.' }]),
      );

      expect(result.accepted, role).toBe(true);
    }
  });

  it('lets an ordinary member read', async () => {
    await expect(
      service.listRequirements(principal(['TECHNICIAN_OPERATOR']), REVISION),
    ).resolves.toEqual([]);
  });
});

describe('T1: an import is scoped to the caller tenant', () => {
  it('looks the revision up under the principal organization, never the request', async () => {
    // The request carries no organization id at all, which is the point: a
    // caller cannot name a tenant, only be one.
    await service.importRequirements(
      principal(),
      request([{ sourceTag: '1', verbatimText: 'text' }]),
    );

    expect(store.revisionLookups[0]?.organizationId).toBe(ORG);
    expect(store.writes[0]?.organizationId).toBe(ORG);
  });

  it('refuses a revision it cannot see', async () => {
    store.revisions.clear();

    await expect(
      service.importRequirements(principal(), request([{ sourceTag: '1', verbatimText: 'text' }])),
    ).rejects.toThrow(/unavailable/i);

    expect(store.writes).toEqual([]);
  });

  it('gives the same answer for another tenant revision as for a missing one', async () => {
    // Two real tenants, not two constants that differ. The revision exists —
    // under OTHER_ORG — and a caller from ORG must be unable to tell that apart
    // from a revision that exists nowhere, or the error itself answers "does
    // that organization have a revision with this id".
    store.revisions.clear();
    store.revisions.add(`${OTHER_ORG}:${REVISION}`);

    const foreign = await service
      .importRequirements(principal(), request([{ sourceTag: '1', verbatimText: 'x' }]))
      .catch((error: Error) => error.message);

    store.revisions.clear();
    const absent = await service
      .importRequirements(principal(), request([{ sourceTag: '1', verbatimText: 'x' }]))
      .catch((error: Error) => error.message);

    expect(foreign).toBe(absent);
    expect(store.writes).toEqual([]);
  });

  it('asks the store using the principal organization on every lookup', async () => {
    // The fake records its arguments, so this fails if the service ever passes
    // an organization id from anywhere but the principal.
    await service.importRequirements(
      principal(),
      request([{ sourceTag: '1', verbatimText: 'text' }]),
    );

    expect(store.revisionLookups.every((lookup) => lookup.organizationId === ORG)).toBe(true);
    expect(store.hashLookups.every((lookup) => lookup.organizationId === ORG)).toBe(true);
    expect(store.hashLookups[0]?.sha).toBe(DIGEST);
  });
});

describe('T1: re-importing the same file changes nothing', () => {
  it('returns the original count and writes nothing', async () => {
    // Content-addressed idempotency. Someone retrying after a timeout gets the
    // same answer, and the count tells them the first attempt landed.
    store.imports.set(`${ORG}:${REVISION}:${DIGEST}`, { id: 'set-1', requirementCount: 42 });

    const result = await service.importRequirements(
      principal(),
      request([{ sourceTag: '1', verbatimText: 'text' }]),
    );

    expect(result.alreadyImported).toBe(true);
    expect(result.importedCount).toBe(42);
    expect(result.accepted).toBe(true);
    expect(store.writes).toEqual([]);
  });

  it('reports a first import as not already imported', async () => {
    const result = await service.importRequirements(
      principal(),
      request([{ sourceTag: '1', verbatimText: 'text' }]),
    );

    expect(result.alreadyImported).toBe(false);
    expect(store.writes).toHaveLength(1);
  });
});

describe('T1: a refused import writes nothing', () => {
  it('reports the problems and leaves the store untouched', async () => {
    const result = await service.importRequirements(
      principal(),
      request([
        { sourceTag: '4.1', verbatimText: 'good' },
        { sourceTag: '4.1', verbatimText: 'duplicate tag' },
      ]),
    );

    expect(result.accepted).toBe(false);
    expect(result.problems[0]?.problem).toBe('DUPLICATE_SOURCE_TAG');
    expect(result.importedCount).toBe(0);
    expect(store.writes).toEqual([]);
  });

  it('refuses a malformed request outright rather than importing part of it', async () => {
    await expect(
      service.importRequirements(principal(), {
        documentRevisionId: REVISION,
        sourceFileSha256: 'not-a-hash',
        sourceFileName: 'x.csv',
        rows: [{ sourceTag: '1', verbatimText: 'text' }],
      }),
    ).rejects.toThrow(/well formed/i);

    expect(store.writes).toEqual([]);
  });

  it('preserves every malformed row as a numbered import problem', async () => {
    // Row defects are expected file-quality feedback, not a malformed command.
    // The service must therefore validate only the envelope and let the planner
    // name each spreadsheet row that needs fixing.
    const result = await service.importRequirements(
      principal(),
      request([
        { sourceTag: '', verbatimText: 'has no tag' },
        { sourceTag: '4.2', verbatimText: '   ' },
        { sourceTag: '4.3', verbatimText: 'text', section: 'x'.repeat(121) },
        { sourceTag: 'x'.repeat(201), verbatimText: 'oversized source tag' },
      ]),
    );

    expect(result).toMatchObject({
      accepted: false,
      importedCount: 0,
      alreadyImported: false,
      problems: [
        { rowNumber: 1, problem: 'MISSING_SOURCE_TAG' },
        { rowNumber: 2, problem: 'MISSING_VERBATIM_TEXT' },
        { rowNumber: 3, problem: 'FIELD_TOO_LONG' },
        { rowNumber: 4, problem: 'FIELD_TOO_LONG' },
      ],
    });
    expect(store.writes).toEqual([]);
  });
});

describe('T1: what reaches the store is what the file said', () => {
  it('passes verbatim text through untouched, whitespace included', async () => {
    const padded = '  The coating shall be applied.  ';

    await service.importRequirements(
      principal(),
      request([{ sourceTag: '1', verbatimText: padded }]),
    );

    expect(store.writes[0]?.requirements[0]?.row.verbatimText).toBe(padded);
  });

  it('keeps the file order and records the importer', async () => {
    await service.importRequirements(
      principal(),
      request([
        { sourceTag: '4.9', verbatimText: 'a' },
        { sourceTag: '4.10', verbatimText: 'b' },
      ]),
    );

    expect(store.writes[0]?.requirements.map((r) => r.row.sourceTag)).toEqual(['4.9', '4.10']);
    expect(store.writes[0]?.importedByPersonId).toBe(PERSON);
    expect(store.writes[0]?.actorSessionId).toBe(principal().sessionId);
  });
});

describe('T1: matrix reads are explicitly scoped and policy-governed', () => {
  it('uses the principal tenant and selected project to list corpus choices', async () => {
    await expect(
      service.requirementSets(principal(['TECHNICIAN_OPERATOR']), PROJECT),
    ).resolves.toEqual([]);

    expect(store.requirementSetQueries).toEqual([{ organizationId: ORG, projectId: PROJECT }]);
  });

  it('uses the principal tenant and the selected project plus requirement set', async () => {
    const query = { projectId: PROJECT, requirementSetId: REQUIREMENT_SET };

    await expect(service.matrix(principal(['TECHNICIAN_OPERATOR']), query)).resolves.toEqual([]);

    expect(store.matrixQueries).toEqual([{ organizationId: ORG, query }]);
  });

  it('uses the same read action for assessment history', async () => {
    const query = { projectId: PROJECT, sourceRequirementId: SOURCE_REQUIREMENT };

    await expect(
      service.assessmentHistory(principal(['TECHNICIAN_OPERATOR']), query),
    ).resolves.toEqual([]);

    expect(store.historyQueries).toEqual([{ organizationId: ORG, query }]);
  });

  it('reads one independent status axis through the same tenant-bound read gate', async () => {
    const query = {
      projectId: PROJECT,
      sourceRequirementId: SOURCE_REQUIREMENT,
      axis: 'VERIFICATION' as const,
    };

    await expect(
      service.statusAxisHistory(principal(['TECHNICIAN_OPERATOR']), query),
    ).resolves.toEqual([]);

    expect(store.statusAxisQueries).toEqual([{ organizationId: ORG, query }]);
  });
});

describe('M2.3: independent status axes are reasoned, authorized decisions', () => {
  const statusRequest = {
    projectId: PROJECT,
    sourceRequirementId: SOURCE_REQUIREMENT,
    axis: 'IMPLEMENTATION',
    status: 'PLANNED',
    rationale: 'The work package is approved for execution.',
    supersedesAxisVersionId: null,
  };

  it('admits engineers and quality engineers while binding the actor', async () => {
    for (const role of ['ENGINEER', 'QUALITY_ENGINEER']) {
      await expect(
        service.recordStatusAxis(principal([role]), statusRequest),
      ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    }

    expect(store.statusAxisWrites).toHaveLength(2);
    expect(store.statusAxisWrites.every((write) => write.organizationId === ORG)).toBe(true);
    expect(store.statusAxisWrites.every((write) => write.actorPersonId === PERSON)).toBe(true);
  });

  it('rejects a status from the wrong axis before persistence', async () => {
    await expect(
      service.recordStatusAxis(principal(['ENGINEER']), {
        ...statusRequest,
        axis: 'IMPLEMENTATION',
        status: 'VERIFIED',
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });

    expect(store.statusAxisWrites).toEqual([]);
  });

  it('maps a stale axis predecessor to a typed conflict', async () => {
    store.statusAxisResult = {
      kind: 'PREDECESSOR_CONFLICT',
      currentAxisVersionId: ASSESSMENT,
    };

    await expect(
      service.recordStatusAxis(principal(['ENGINEER']), statusRequest),
    ).rejects.toMatchObject({
      code: 'VERSION_CONFLICT',
      details: { currentAxisVersionId: ASSESSMENT },
    });
  });
});

describe('T1: assessment recording is a reasoned, authorized decision', () => {
  it('admits engineers and quality engineers, binding attribution to the principal', async () => {
    store.assessmentResult = { kind: 'RECORDED', assessment: recordedAssessment() };

    for (const role of ['ENGINEER', 'QUALITY_ENGINEER']) {
      await expect(
        service.recordAssessment(principal([role]), assessmentRequest()),
      ).resolves.toEqual(recordedAssessment());
    }

    expect(store.assessmentWrites).toHaveLength(2);
    expect(store.assessmentWrites.every((write) => write.organizationId === ORG)).toBe(true);
    expect(store.assessmentWrites.every((write) => write.actorPersonId === PERSON)).toBe(true);
    expect(
      store.assessmentWrites.every((write) => write.actorSessionId === principal().sessionId),
    ).toBe(true);
  });

  it('refuses document control before the assessment store is touched', async () => {
    // Document control decides which corpus is authoritative. It does not gain
    // technical adjudication authority merely by importing that corpus.
    await expect(
      service.recordAssessment(principal(['DOCUMENT_CONTROLLER_ADMIN']), assessmentRequest()),
    ).rejects.toThrow(/not permitted/i);

    expect(store.assessmentWrites).toEqual([]);
  });

  it('reports the not-applicable rationale rule before database validation would be the only explanation', async () => {
    await expect(
      service.recordAssessment(
        principal(['ENGINEER']),
        assessmentRequest({ applicability: 'NOT_APPLICABLE', rationale: null }),
      ),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'A rationale is required when ruling a requirement out.',
    });

    store.tailoringCode = {
      id: 'TAILOR',
      label: 'Tailored requirement',
      definition: 'Requires a human rationale under the active project scheme.',
      requiresRationale: true,
      requiresEvidence: false,
      countsAsGap: false,
      requiresExternalAcceptance: false,
      isTerminal: false,
    };

    await expect(
      service.recordAssessment(
        principal(['ENGINEER']),
        assessmentRequest({ tailoringSchemeId: ASSESSMENT, code: 'TAILOR', rationale: null }),
      ),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'The selected tailoring code requires a rationale.',
    });
    expect(store.assessmentWrites).toEqual([]);
  });

  it('keeps unrelated malformed assessment input as a generic transport error', async () => {
    await expect(
      service.recordAssessment(
        principal(['ENGINEER']),
        assessmentRequest({ sourceRequirementId: 'not-a-uuid' }),
      ),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'The assessment is not well formed.',
    });

    expect(store.assessmentWrites).toEqual([]);
  });

  it('keeps the rationale diagnostic when it accompanies another malformed field', async () => {
    await expect(
      service.recordAssessment(
        principal(['ENGINEER']),
        assessmentRequest({
          sourceRequirementId: 'not-a-uuid',
          applicability: 'NOT_APPLICABLE',
          rationale: null,
        }),
      ),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'A rationale is required when ruling a requirement out.',
    });

    expect(store.assessmentWrites).toEqual([]);
  });

  it('does not misclassify an invalid rationale value as the tailored-decision rationale rule', async () => {
    await expect(
      service.recordAssessment(principal(['ENGINEER']), assessmentRequest({ rationale: '   ' })),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'The assessment is not well formed.',
    });

    expect(store.assessmentWrites).toEqual([]);
  });

  it('rejects an overlong rationale before it can create an unreadable durable gap', async () => {
    await expect(
      service.recordAssessment(
        principal(['ENGINEER']),
        assessmentRequest({ rationale: 'r'.repeat(12_001) }),
      ),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'The assessment is not well formed.',
    });

    expect(store.assessmentWrites).toEqual([]);
  });

  it('maps a missing or foreign matrix cell to a non-enumerating not-found error', async () => {
    store.assessmentResult = { kind: 'NOT_FOUND' };

    await expect(
      service.recordAssessment(principal(['ENGINEER']), assessmentRequest()),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'The tailoring matrix cell is unavailable.',
    });
  });

  it('maps a stale predecessor to a typed conflict with the current id', async () => {
    store.assessmentResult = {
      kind: 'PREDECESSOR_CONFLICT',
      currentAssessmentId: ASSESSMENT,
    };

    await expect(
      service.recordAssessment(principal(['ENGINEER']), assessmentRequest()),
    ).rejects.toMatchObject({
      code: 'VERSION_CONFLICT',
      message: 'This assessment has changed; reload the matrix before retrying.',
      details: { currentAssessmentId: ASSESSMENT },
    });
  });
});

describe('T3: code semantics are resolved before an assessment is written', () => {
  it('refuses an unavailable code without revealing whether the scheme is foreign', async () => {
    await expect(
      service.recordAssessment(
        principal(['ENGINEER']),
        assessmentRequest({ tailoringSchemeId: TAILORING_SCHEME, code: 'GAP' }),
      ),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'The selected tailoring code is unavailable.',
    });

    expect(store.tailoringCodeLookups).toEqual([
      {
        organizationId: ORG,
        projectId: PROJECT,
        tailoringSchemeId: TAILORING_SCHEME,
        codeId: 'GAP',
      },
    ]);
    expect(store.assessmentWrites).toEqual([]);
  });

  it('refuses a code-free manual assessment under an inactive scheme before writing it', async () => {
    // The requested scheme is deliberately second. This proves the preflight
    // resolves the submitted id rather than accepting whichever active scheme
    // happens to be listed first.
    store.tailoringSchemes = [
      tailoringScheme({
        id: '0190f000-0000-7000-8000-00000000009b',
        name: 'Unrelated active vocabulary',
        isActive: true,
      }),
      tailoringScheme({ isActive: false }),
    ];

    await expect(
      service.recordAssessment(
        principal(['ENGINEER']),
        assessmentRequest({ tailoringSchemeId: TAILORING_SCHEME, code: null }),
      ),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'The selected tailoring code is unavailable.',
    });

    expect(store.tailoringSchemeQueries).toEqual([{ organizationId: ORG, projectId: PROJECT }]);
    expect(store.tailoringCodeLookups).toEqual([]);
    expect(store.assessmentWrites).toEqual([]);
  });

  it('allows a code-free manual assessment under the active scheme', async () => {
    store.tailoringSchemes = [tailoringScheme({ isActive: true })];
    store.assessmentResult = { kind: 'RECORDED', assessment: recordedAssessment() };

    await expect(
      service.recordAssessment(
        principal(['ENGINEER']),
        assessmentRequest({ tailoringSchemeId: TAILORING_SCHEME, code: null }),
      ),
    ).resolves.toEqual(recordedAssessment());

    expect(store.tailoringCodeLookups).toEqual([]);
    expect(store.assessmentWrites).toHaveLength(1);
    expect(store.assessmentWrites[0]?.assessment).toMatchObject({
      tailoringSchemeId: TAILORING_SCHEME,
      code: null,
    });
  });

  it('accepts a rationale when the selected code requires one', async () => {
    store.tailoringCode = tailoringCode({ requiresRationale: true });
    store.assessmentResult = { kind: 'RECORDED', assessment: recordedAssessment() };

    await expect(
      service.recordAssessment(
        principal(['ENGINEER']),
        assessmentRequest({
          tailoringSchemeId: TAILORING_SCHEME,
          code: 'GAP',
          rationale: 'The adjudicator documented why this gap code applies.',
        }),
      ),
    ).resolves.toEqual(recordedAssessment());

    expect(store.assessmentWrites).toHaveLength(1);
    expect(store.assessmentWrites[0]?.assessment).toMatchObject({
      tailoringSchemeId: TAILORING_SCHEME,
      code: 'GAP',
      rationale: 'The adjudicator documented why this gap code applies.',
    });
  });

  it('refuses a code that requires evidence until an artifact-bound link is supplied', async () => {
    store.tailoringCode = tailoringCode({ requiresRationale: false, requiresEvidence: true });

    await expect(
      service.recordAssessment(
        principal(['ENGINEER']),
        assessmentRequest({ tailoringSchemeId: TAILORING_SCHEME, code: 'GAP' }),
      ),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'The selected tailoring code requires at least one evidence link.',
    });
    expect(store.assessmentWrites).toEqual([]);

    store.assessmentResult = { kind: 'RECORDED', assessment: recordedAssessment() };

    await expect(
      service.recordAssessment(
        principal(['ENGINEER']),
        assessmentRequest({
          tailoringSchemeId: TAILORING_SCHEME,
          code: 'GAP',
          evidence: [
            {
              artifactDocumentRevisionId: ARTIFACT_REVISION,
              summary: 'Qualification procedure records the result.',
              sourceLabel: 'PROC-001',
            },
          ],
        }),
      ),
    ).resolves.toEqual(recordedAssessment());

    expect(store.assessmentWrites).toHaveLength(1);
    expect(store.assessmentWrites[0]?.assessment.evidence).toEqual([
      {
        artifactDocumentRevisionId: ARTIFACT_REVISION,
        summary: 'Qualification procedure records the result.',
        sourceLabel: 'PROC-001',
      },
    ]);
  });

  it('maps a transaction-time inactive-vocabulary race to the same unavailable-code boundary', async () => {
    store.tailoringCode = tailoringCode({ requiresRationale: false, requiresEvidence: false });
    store.assessmentResult = { kind: 'CODE_UNAVAILABLE' };

    await expect(
      service.recordAssessment(
        principal(['ENGINEER']),
        assessmentRequest({ tailoringSchemeId: TAILORING_SCHEME, code: 'GAP' }),
      ),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'The selected tailoring code is unavailable.',
    });
  });

  it('maps a transaction-time invalid evidence artifact to a safe request error', async () => {
    store.tailoringCode = tailoringCode({ requiresRationale: false, requiresEvidence: true });
    store.assessmentResult = { kind: 'EVIDENCE_UNAVAILABLE' };

    await expect(
      service.recordAssessment(
        principal(['ENGINEER']),
        assessmentRequest({
          tailoringSchemeId: TAILORING_SCHEME,
          code: 'GAP',
          evidence: [
            {
              artifactDocumentRevisionId: ARTIFACT_REVISION,
              summary: 'The selected artifact was archived without release provenance.',
              sourceLabel: null,
            },
          ],
        }),
      ),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message:
        'Each evidence artifact must be a released, obsolete, or release-provenance archived revision.',
    });
  });
});

describe('T3: tailoring schemes are governed, scoped, and immutable after creation', () => {
  const schemeRequest = {
    projectId: PROJECT,
    name: 'Operational tailoring',
    description: 'A test scheme with a durable gap code.',
    codes: [
      {
        id: 'GAP',
        label: 'Gap remains',
        definition: 'The requirement remains open and must be closed through a work item.',
        requiresRationale: true,
        requiresEvidence: true,
        countsAsGap: true,
        requiresExternalAcceptance: true,
        isTerminal: false,
      },
    ],
    activate: true,
  };

  it('lets any member list the selected project schemes under their own tenant', async () => {
    store.tailoringSchemes = [tailoringScheme()];

    await expect(
      service.listTailoringSchemes(principal(['TECHNICIAN_OPERATOR']), PROJECT),
    ).resolves.toEqual([tailoringScheme()]);

    expect(store.tailoringSchemeQueries).toEqual([{ organizationId: ORG, projectId: PROJECT }]);
  });

  it('admits document control and quality to create a scheme, binding attribution to the principal', async () => {
    store.createdScheme = tailoringScheme();

    for (const role of ['DOCUMENT_CONTROLLER_ADMIN', 'QUALITY_ENGINEER']) {
      await expect(
        service.createTailoringScheme(principal([role]), schemeRequest),
      ).resolves.toEqual(tailoringScheme());
    }

    expect(store.tailoringSchemeWrites).toHaveLength(2);
    expect(store.tailoringSchemeWrites.every((write) => write.organizationId === ORG)).toBe(true);
    expect(store.tailoringSchemeWrites.every((write) => write.actorPersonId === PERSON)).toBe(true);
    expect(
      store.tailoringSchemeWrites.every((write) => write.actorSessionId === principal().sessionId),
    ).toBe(true);
    expect(store.tailoringSchemeWrites[0]?.request).toEqual(schemeRequest);
  });

  it('refuses an engineer before attempting scheme creation', async () => {
    await expect(
      service.createTailoringScheme(principal(['ENGINEER']), schemeRequest),
    ).rejects.toThrow(/not permitted/i);

    expect(store.tailoringSchemeWrites).toEqual([]);
  });

  it('maps malformed and unavailable scheme creation without creating a partial vocabulary', async () => {
    await expect(
      service.createTailoringScheme(principal(['DOCUMENT_CONTROLLER_ADMIN']), {
        projectId: 'not-a-uuid',
      }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'The tailoring scheme is not well formed.',
    });
    expect(store.tailoringSchemeWrites).toEqual([]);

    await expect(
      service.createTailoringScheme(principal(['DOCUMENT_CONTROLLER_ADMIN']), schemeRequest),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'The project is unavailable.',
    });
    expect(store.tailoringSchemeWrites).toHaveLength(1);
  });

  it('activates a known project scheme and maps an unavailable one to not found', async () => {
    store.activatedSchemeResult = { kind: 'ACTIVATED', scheme: tailoringScheme() };

    await expect(
      service.activateTailoringScheme(principal(['QUALITY_ENGINEER']), {
        projectId: PROJECT,
        tailoringSchemeId: TAILORING_SCHEME,
      }),
    ).resolves.toEqual(tailoringScheme());

    expect(store.tailoringSchemeActivationWrites).toEqual([
      {
        organizationId: ORG,
        actorPersonId: PERSON,
        actorSessionId: principal().sessionId,
        projectId: PROJECT,
        tailoringSchemeId: TAILORING_SCHEME,
      },
    ]);

    store.activatedSchemeResult = { kind: 'NOT_FOUND' };
    await expect(
      service.activateTailoringScheme(principal(['QUALITY_ENGINEER']), {
        projectId: PROJECT,
        tailoringSchemeId: TAILORING_SCHEME,
      }),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'The tailoring scheme is unavailable.',
    });
  });

  it('rejects a malformed scheme activation selector before touching the store', async () => {
    await expect(
      service.activateTailoringScheme(principal(['QUALITY_ENGINEER']), {
        projectId: 'not-a-uuid',
        tailoringSchemeId: TAILORING_SCHEME,
      }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'The tailoring scheme selector is not well formed.',
    });

    expect(store.tailoringSchemeActivationWrites).toEqual([]);
  });
});

describe('T3: scope claims and evidence are human-attributed technical case records', () => {
  it('records a requirement-specific scope claim for an engineer and refuses document control', async () => {
    store.scopeClaim = scopeClaim();
    const request = {
      projectId: PROJECT,
      sourceRequirementId: SOURCE_REQUIREMENT,
      statement: 'The project operates the cited production line.',
      sourceLabel: 'Scope definition',
    };

    await expect(
      service.recordProjectScopeClaim(principal(['ENGINEER']), request),
    ).resolves.toEqual(scopeClaim());
    expect(store.scopeClaimWrites).toEqual([
      {
        organizationId: ORG,
        actorPersonId: PERSON,
        actorSessionId: principal().sessionId,
        request,
      },
    ]);

    await expect(
      service.recordProjectScopeClaim(principal(['DOCUMENT_CONTROLLER_ADMIN']), request),
    ).rejects.toThrow(/not permitted/i);
    expect(store.scopeClaimWrites).toHaveLength(1);
  });

  it('maps malformed or unavailable scope claims without accepting a partial claim', async () => {
    await expect(
      service.recordProjectScopeClaim(principal(['ENGINEER']), { projectId: PROJECT }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'The scope claim is not well formed.',
    });
    expect(store.scopeClaimWrites).toEqual([]);

    await expect(
      service.recordProjectScopeClaim(principal(['ENGINEER']), {
        projectId: PROJECT,
        sourceRequirementId: null,
        statement: 'The project scope is fixed by its charter.',
        sourceLabel: null,
      }),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'The project or source requirement is unavailable.',
    });
    expect(store.scopeClaimWrites).toHaveLength(1);
  });

  it('lists only artifact identities visible to the caller tenant', async () => {
    store.evidenceArtifacts = [evidenceArtifact()];

    await expect(
      service.listEvidenceArtifacts(principal(['TECHNICIAN_OPERATOR'])),
    ).resolves.toEqual([evidenceArtifact()]);

    expect(store.evidenceArtifactQueries).toEqual([ORG]);
  });

  it('records an artifact-bound evidence link with principal attribution', async () => {
    store.evidenceResult = { kind: 'RECORDED', evidence: evidenceSummary() };
    const request = {
      artifactDocumentRevisionId: ARTIFACT_REVISION,
      summary: 'Procedure section 4 records the completed qualification.',
      sourceLabel: 'PROC-001 section 4',
    };

    await expect(
      service.recordEvidence(principal(['ENGINEER']), ASSESSMENT, request),
    ).resolves.toEqual(evidenceSummary());

    expect(store.evidenceWrites).toEqual([
      {
        organizationId: ORG,
        actorPersonId: PERSON,
        actorSessionId: principal().sessionId,
        tailoringAssessmentId: ASSESSMENT,
        request,
      },
    ]);
  });

  it('refuses unauthorized, malformed, and unavailable evidence links', async () => {
    const validRequest = {
      artifactDocumentRevisionId: ARTIFACT_REVISION,
      summary: 'Procedure section 4 records the completed qualification.',
      sourceLabel: 'PROC-001 section 4',
    };

    await expect(
      service.recordEvidence(principal(['DOCUMENT_CONTROLLER_ADMIN']), ASSESSMENT, validRequest),
    ).rejects.toThrow(/not permitted/i);
    await expect(
      service.recordEvidence(principal(['ENGINEER']), ASSESSMENT, { summary: 'missing artifact' }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'The evidence link is not well formed.',
    });
    expect(store.evidenceWrites).toEqual([]);

    await expect(
      service.recordEvidence(principal(['ENGINEER']), ASSESSMENT, validRequest),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'The assessment or evidence artifact is unavailable.',
    });
    expect(store.evidenceWrites).toHaveLength(1);
  });
});

describe('T3: gaps are linked and closed only through governed closure actions', () => {
  const closureActionRequest = {
    projectId: PROJECT,
    workItemId: WORK_ITEM,
    linkType: 'CLOSURE_ACTION' as const,
  };
  const closeRequest = {
    closureRationale: 'The linked qualification work item is complete.',
    externalAcceptanceReference: null,
    externalAcceptedAt: null,
  };

  it('lets any member list project gaps under the caller tenant', async () => {
    store.gaps = [gap()];

    await expect(service.listGaps(principal(['TECHNICIAN_OPERATOR']), PROJECT)).resolves.toEqual([
      gap(),
    ]);

    expect(store.gapQueries).toEqual([{ organizationId: ORG, projectId: PROJECT }]);
  });

  it('links a typed closure action with engineer attribution', async () => {
    store.gapWorkItemResult = { kind: 'LINKED', link: gapWorkItem() };

    await expect(
      service.linkGapWorkItem(principal(['ENGINEER']), GAP, closureActionRequest),
    ).resolves.toEqual(gapWorkItem());

    expect(store.gapWorkItemWrites).toEqual([
      {
        organizationId: ORG,
        actorPersonId: PERSON,
        actorSessionId: principal().sessionId,
        gapId: GAP,
        request: closureActionRequest,
      },
    ]);
  });

  it('refuses unauthorized or malformed closure-action links before a write', async () => {
    await expect(
      service.linkGapWorkItem(principal(['DOCUMENT_CONTROLLER_ADMIN']), GAP, closureActionRequest),
    ).rejects.toThrow(/not permitted/i);
    await expect(
      service.linkGapWorkItem(principal(['ENGINEER']), GAP, { projectId: PROJECT }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'The closure-action link is not well formed.',
    });

    expect(store.gapWorkItemWrites).toEqual([]);
  });

  it('maps missing, non-open, and cancelled closure actions to governed conflicts', async () => {
    await expect(
      service.linkGapWorkItem(principal(['ENGINEER']), GAP, closureActionRequest),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'The gap or work item is unavailable.',
    });

    store.gapWorkItemResult = { kind: 'NOT_LINKABLE', reason: 'GAP_NOT_OPEN' };
    await expect(
      service.linkGapWorkItem(principal(['ENGINEER']), GAP, closureActionRequest),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'Closure actions may be linked only to an open gap.',
    });

    store.gapWorkItemResult = { kind: 'NOT_LINKABLE', reason: 'WORK_ITEM_CANCELLED' };
    await expect(
      service.linkGapWorkItem(principal(['ENGINEER']), GAP, closureActionRequest),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'A cancelled work item cannot be linked as a closure action.',
    });
  });

  it('closes a gap only through a technical or quality decision, retaining attribution', async () => {
    const closedGap = gap({
      state: 'CLOSED',
      closedAt: '2026-08-03T12:15:00.000Z',
      closedByPersonId: PERSON,
      closureRationale: closeRequest.closureRationale,
    });
    store.closeGapResult = { kind: 'CLOSED', gap: closedGap };

    await expect(
      service.closeGap(principal(['QUALITY_ENGINEER']), GAP, closeRequest),
    ).resolves.toEqual(closedGap);
    expect(store.gapCloseWrites).toEqual([
      {
        organizationId: ORG,
        actorPersonId: PERSON,
        actorSessionId: principal().sessionId,
        gapId: GAP,
        request: closeRequest,
      },
    ]);
  });

  it('refuses unauthorized or malformed closure, and maps missing and unmet closure conditions', async () => {
    await expect(
      service.closeGap(principal(['DOCUMENT_CONTROLLER_ADMIN']), GAP, closeRequest),
    ).rejects.toThrow(/not permitted/i);
    await expect(
      service.closeGap(principal(['ENGINEER']), GAP, { closureRationale: '   ' }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'The gap closure is not well formed.',
    });
    expect(store.gapCloseWrites).toEqual([]);

    await expect(
      service.closeGap(principal(['ENGINEER']), GAP, closeRequest),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'The gap is unavailable.',
    });

    store.closeGapResult = { kind: 'NOT_CLOSABLE' };
    await expect(
      service.closeGap(principal(['ENGINEER']), GAP, closeRequest),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
      message:
        'The gap remains open until every closure action is closed and any required external acceptance is recorded.',
    });
  });
});

describe('T4: frozen matrix revisions are technical status reports with separate export authority', () => {
  const selector = { projectId: PROJECT, requirementSetId: REQUIREMENT_SET };

  it('freezes only through engineer or quality authority and retains the authenticated attribution', async () => {
    const frozen = matrixRevision();
    store.matrixRevisionResult = { kind: 'FROZEN', revision: frozen };

    await expect(service.freezeMatrixRevision(principal(['ENGINEER']), selector)).resolves.toEqual(
      frozen,
    );

    expect(store.matrixRevisionWrites).toEqual([
      {
        organizationId: ORG,
        actorPersonId: PERSON,
        actorSessionId: principal().sessionId,
        request: selector,
      },
    ]);

    await expect(
      service.freezeMatrixRevision(principal(['PROGRAM_PROJECT_MANAGER']), selector),
    ).rejects.toThrow(/not permitted/i);
    expect(store.matrixRevisionWrites).toHaveLength(1);
  });

  it('refuses malformed or unavailable freeze selectors without inventing a completion result', async () => {
    await expect(
      service.freezeMatrixRevision(principal(['QUALITY_ENGINEER']), { projectId: PROJECT }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'The matrix revision selector is not well formed.',
    });
    expect(store.matrixRevisionWrites).toEqual([]);

    await expect(
      service.freezeMatrixRevision(principal(['QUALITY_ENGINEER']), selector),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'The selected matrix is unavailable.',
    });
  });

  it('lets program/project management retrieve, but not alter, stored status reports', async () => {
    const frozen = matrixRevision();
    store.matrixRevisions = [frozen];

    await expect(
      service.listMatrixRevisions(principal(['PROGRAM_PROJECT_MANAGER']), selector),
    ).resolves.toEqual([frozen]);
    await expect(
      service.findMatrixRevision(principal(['PROGRAM_PROJECT_MANAGER']), {
        matrixRevisionId: MATRIX_REVISION,
      }),
    ).resolves.toEqual(frozen);

    expect(store.matrixRevisionListQueries).toEqual([{ organizationId: ORG, query: selector }]);
    expect(store.matrixRevisionLookups).toEqual([
      { organizationId: ORG, matrixRevisionId: MATRIX_REVISION },
    ]);
  });

  it('rejects malformed matrix-revision selectors and does not turn unavailable reports into a result', async () => {
    const manager = principal(['PROGRAM_PROJECT_MANAGER']);

    await expect(
      service.listMatrixRevisions(manager, { projectId: PROJECT }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'The matrix revision selector is not well formed.',
    });
    await expect(
      service.findMatrixRevision(manager, { matrixRevisionId: 'not-a-uuid' }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'The matrix revision selector is not well formed.',
    });
    expect(store.matrixRevisionListQueries).toEqual([]);
    expect(store.matrixRevisionLookups).toEqual([]);

    await expect(
      service.findMatrixRevision(manager, { matrixRevisionId: MATRIX_REVISION }),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'The matrix revision is unavailable.',
    });
  });

  it('permits program/project management to retrieve the exact stored export bytes', async () => {
    const content = Buffer.from('requirement\n');
    const artifact = {
      id: GAP_WORK_ITEM,
      matrixRevisionId: MATRIX_REVISION,
      format: 'CSV' as const,
      contentSha256: createHash('sha256').update(content).digest('hex'),
      rendererVersion: 'forgeops.matrix-revision-artifact/v1',
      createdAt: '2026-08-04T12:00:00.000Z',
    };
    store.matrixRevisionArtifacts = [{ artifact, content }];

    await expect(
      service.findMatrixRevisionArtifact(principal(['PROGRAM_PROJECT_MANAGER']), {
        matrixRevisionId: MATRIX_REVISION,
        format: 'CSV',
      }),
    ).resolves.toEqual(store.matrixRevisionArtifacts[0]);
    expect(store.matrixRevisionArtifactQueries).toEqual([
      { organizationId: ORG, matrixRevisionId: MATRIX_REVISION, format: 'CSV' },
    ]);

    await expect(
      service.findMatrixRevisionArtifact(principal(['TECHNICIAN_OPERATOR']), {
        matrixRevisionId: MATRIX_REVISION,
        format: 'CSV',
      }),
    ).rejects.toThrow(/not permitted/i);
  });

  it('fails closed rather than serving bytes that do not match their stored digest', async () => {
    store.matrixRevisionArtifacts = [
      {
        artifact: {
          id: GAP_WORK_ITEM,
          matrixRevisionId: MATRIX_REVISION,
          format: 'CSV',
          contentSha256: DIGEST,
          rendererVersion: 'forgeops.matrix-revision-artifact/v1',
          createdAt: '2026-08-04T12:00:00.000Z',
        },
        content: Buffer.from('corrupted report bytes'),
      },
    ];

    await expect(
      service.findMatrixRevisionArtifact(principal(['PROGRAM_PROJECT_MANAGER']), {
        matrixRevisionId: MATRIX_REVISION,
        format: 'CSV',
      }),
    ).rejects.toMatchObject({
      code: 'INTERNAL',
      message: 'The stored matrix revision artifact failed integrity verification.',
    });
  });

  it('rejects malformed or unavailable matrix-revision artifact selectors', async () => {
    const manager = principal(['PROGRAM_PROJECT_MANAGER']);

    await expect(
      service.findMatrixRevisionArtifact(manager, {
        matrixRevisionId: MATRIX_REVISION,
        format: 'PDF',
      }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'The matrix revision artifact selector is not well formed.',
    });
    expect(store.matrixRevisionArtifactQueries).toEqual([]);

    await expect(
      service.findMatrixRevisionArtifact(manager, {
        matrixRevisionId: MATRIX_REVISION,
        format: 'XLSX',
      }),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'The matrix revision artifact is unavailable.',
    });
  });
});

describe('D-0051: narrative documents are human-authored Word deliverables over a frozen revision', () => {
  const guideSelector = { matrixRevisionId: MATRIX_REVISION, kind: 'IMPLEMENTATION_GUIDE' };
  const guideUpdate = {
    expectedVersion: 1,
    content: {
      kind: 'IMPLEMENTATION_GUIDE',
      title: 'Updated implementation guide title',
      purpose: 'Explain the frozen adjudications to the synthetic build team.',
      translationRules: null,
      requirementNarratives: [],
    },
  };

  it('lets an engineer create, read, edit, and download the human draft', async () => {
    const draft = narrativeDocumentDraft();
    const content = Buffer.from('synthetic docx bytes');
    const initialArtifact = draft.artifacts[0];
    if (initialArtifact === undefined) {
      throw new Error('The narrative document fixture must include its first artifact.');
    }
    const artifact = {
      ...initialArtifact,
      contentSha256: createHash('sha256').update(content).digest('hex'),
    };
    store.narrativeDocumentCreateResult = { kind: 'CREATED', draft };
    store.narrativeDocumentDrafts = [draft];
    store.narrativeDocumentUpdateResult = {
      kind: 'UPDATED',
      draft: narrativeDocumentDraft({ version: 2 }),
    };
    store.narrativeDocumentArtifacts = [{ artifact, kind: 'IMPLEMENTATION_GUIDE', content }];

    await expect(
      service.createNarrativeDocumentDraft(principal(['ENGINEER']), guideSelector),
    ).resolves.toEqual(draft);
    await expect(
      service.findNarrativeDocumentDraft(principal(['ENGINEER']), guideSelector),
    ).resolves.toEqual(draft);
    await expect(
      service.updateNarrativeDocumentDraft(
        principal(['ENGINEER']),
        NARRATIVE_DOCUMENT,
        guideUpdate,
      ),
    ).resolves.toMatchObject({ version: 2 });
    await expect(
      service.findNarrativeDocumentArtifact(principal(['ENGINEER']), {
        narrativeDocumentDraftId: NARRATIVE_DOCUMENT,
        version: 1,
      }),
    ).resolves.toEqual({ artifact, kind: 'IMPLEMENTATION_GUIDE', content });

    expect(store.narrativeDocumentCreateWrites).toEqual([
      {
        organizationId: ORG,
        actorPersonId: PERSON,
        actorSessionId: principal().sessionId,
        matrixRevisionId: MATRIX_REVISION,
        kind: 'IMPLEMENTATION_GUIDE',
      },
    ]);
    expect(store.narrativeDocumentUpdateWrites).toEqual([
      {
        organizationId: ORG,
        actorPersonId: PERSON,
        actorSessionId: principal().sessionId,
        narrativeDocumentDraftId: NARRATIVE_DOCUMENT,
        request: guideUpdate,
      },
    ]);
  });

  it('treats a repeated create as the one existing draft, not a second document', async () => {
    const draft = narrativeDocumentDraft();
    store.narrativeDocumentCreateResult = { kind: 'EXISTING', draft };

    await expect(
      service.createNarrativeDocumentDraft(principal(['QUALITY_ENGINEER']), guideSelector),
    ).resolves.toEqual(draft);
  });

  it('lets program/project management read but never author the deliverable', async () => {
    store.narrativeDocumentDrafts = [narrativeDocumentDraft()];

    await expect(
      service.findNarrativeDocumentDraft(principal(['PROGRAM_PROJECT_MANAGER']), guideSelector),
    ).resolves.toMatchObject({ id: NARRATIVE_DOCUMENT });

    await expect(
      service.createNarrativeDocumentDraft(principal(['PROGRAM_PROJECT_MANAGER']), guideSelector),
    ).rejects.toThrow(/not permitted/i);
    await expect(
      service.updateNarrativeDocumentDraft(
        principal(['PROGRAM_PROJECT_MANAGER']),
        NARRATIVE_DOCUMENT,
        guideUpdate,
      ),
    ).rejects.toThrow(/not permitted/i);
    expect(store.narrativeDocumentCreateWrites).toEqual([]);
    expect(store.narrativeDocumentUpdateWrites).toEqual([]);
  });

  it('does not give narrative authority to an ordinary member and fails closed on a corrupt stored artifact', async () => {
    await expect(
      service.createNarrativeDocumentDraft(principal(['TECHNICIAN_OPERATOR']), guideSelector),
    ).rejects.toThrow(/not permitted/i);
    expect(store.narrativeDocumentCreateWrites).toEqual([]);

    const corruptArtifact = narrativeDocumentDraft().artifacts[0];
    if (corruptArtifact === undefined) {
      throw new Error('The narrative document fixture must include its first artifact.');
    }
    store.narrativeDocumentArtifacts = [
      {
        artifact: corruptArtifact,
        kind: 'IMPLEMENTATION_GUIDE',
        content: Buffer.from('tampered docx bytes'),
      },
    ];
    await expect(
      service.findNarrativeDocumentArtifact(principal(['ENGINEER']), {
        narrativeDocumentDraftId: NARRATIVE_DOCUMENT,
        version: 1,
      }),
    ).rejects.toMatchObject({
      code: 'INTERNAL',
      message: 'The stored narrative document artifact failed integrity verification.',
    });
  });

  it('reports a stale optimistic edit as a version conflict carrying the current version', async () => {
    store.narrativeDocumentUpdateResult = { kind: 'VERSION_CONFLICT', currentVersion: 4 };

    await expect(
      service.updateNarrativeDocumentDraft(
        principal(['ENGINEER']),
        NARRATIVE_DOCUMENT,
        guideUpdate,
      ),
    ).rejects.toMatchObject({
      code: 'VERSION_CONFLICT',
      message: 'This narrative document draft has changed; reload it before retrying.',
      details: { currentVersion: 4 },
    });
  });

  it('rejects content of the wrong kind and content naming ids outside the frozen revision', async () => {
    store.narrativeDocumentUpdateResult = { kind: 'KIND_MISMATCH' };
    await expect(
      service.updateNarrativeDocumentDraft(
        principal(['ENGINEER']),
        NARRATIVE_DOCUMENT,
        guideUpdate,
      ),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'The narrative document content does not match the draft kind.',
    });

    store.narrativeDocumentUpdateResult = {
      kind: 'INVALID_REFERENCE',
      message: `Gap ${GAP} is not part of the frozen matrix revision.`,
    };
    await expect(
      service.updateNarrativeDocumentDraft(
        principal(['ENGINEER']),
        NARRATIVE_DOCUMENT,
        guideUpdate,
      ),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: `Gap ${GAP} is not part of the frozen matrix revision.`,
    });
  });

  it('rejects malformed narrative selectors and reports unavailable drafts or stored artifacts precisely', async () => {
    const engineer = principal(['ENGINEER']);

    await expect(
      service.findNarrativeDocumentDraft(engineer, {
        matrixRevisionId: MATRIX_REVISION,
        kind: 'STATUS_DECK',
      }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'The narrative document selector is not well formed.',
    });
    await expect(
      service.createNarrativeDocumentDraft(engineer, { matrixRevisionId: 'not-a-uuid' }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'The narrative document selector is not well formed.',
    });
    expect(store.narrativeDocumentDraftQueries).toEqual([]);
    expect(store.narrativeDocumentCreateWrites).toEqual([]);

    await expect(
      service.updateNarrativeDocumentDraft(engineer, 'not-a-uuid', guideUpdate),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'The narrative document update is not well formed.',
    });
    await expect(
      service.updateNarrativeDocumentDraft(engineer, NARRATIVE_DOCUMENT, {
        expectedVersion: 1,
        content: { kind: 'IMPLEMENTATION_GUIDE', title: '' },
      }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'The narrative document update is not well formed.',
    });
    expect(store.narrativeDocumentUpdateWrites).toEqual([]);

    await expect(
      service.findNarrativeDocumentArtifact(engineer, {
        narrativeDocumentDraftId: NARRATIVE_DOCUMENT,
        version: 0,
      }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'The narrative document artifact selector is not well formed.',
    });
    expect(store.narrativeDocumentArtifactQueries).toEqual([]);

    await expect(service.findNarrativeDocumentDraft(engineer, guideSelector)).rejects.toMatchObject(
      {
        code: 'NOT_FOUND',
        message: 'The narrative document draft is unavailable.',
      },
    );
    await expect(
      service.createNarrativeDocumentDraft(engineer, guideSelector),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'The frozen matrix revision is unavailable.',
    });
    await expect(
      service.updateNarrativeDocumentDraft(engineer, NARRATIVE_DOCUMENT, guideUpdate),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'The narrative document draft is unavailable.',
    });
    await expect(
      service.findNarrativeDocumentArtifact(engineer, {
        narrativeDocumentDraftId: NARRATIVE_DOCUMENT,
        version: 1,
      }),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'The narrative document artifact is unavailable.',
    });
  });
});
