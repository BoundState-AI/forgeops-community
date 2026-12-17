// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  type AuthenticatedPrincipal,
  GapCloseRequestSchema,
  type Gap,
  GapWorkItemCreateRequestSchema,
  type GapWorkItem,
  MatrixRevisionFreezeRequestSchema,
  MatrixRevisionArtifactPathSchema,
  MatrixRevisionListQuerySchema,
  MatrixRevisionPathSchema,
  type MatrixRevision,
  type MatrixRow,
  NarrativeDocumentArtifactPathSchema,
  NarrativeDocumentCreateRequestSchema,
  NarrativeDocumentDraftPathSchema,
  NarrativeDocumentSelectorSchema,
  NarrativeDocumentUpdateRequestSchema,
  type NarrativeDocumentDraft,
  ProjectScopeClaimCreateRequestSchema,
  type ProjectScopeClaim,
  type RequirementImportEnvelope,
  RequirementImportEnvelopeSchema,
  type RequirementImportResult,
  RequirementStatusAxisHistoryQuerySchema,
  RequirementStatusAxisInputSchema,
  type RequirementStatusAxisHistoryQuery,
  type RequirementStatusAxisRecord,
  type RequirementSetSummary,
  type SourceRequirement,
  type TailoringAssessment,
  type TailoringAssessmentHistoryQuery,
  canonicalNotApplicablePayload,
  TailoringAssessmentInputSchema,
  TailoringApplicabilityRequestInputSchema,
  TailoringApplicabilityRequestPathSchema,
  type TailoringApplicabilityRequest,
  type TailoringApplicabilityApproval,
  TailoringEvidenceCreateRequestSchema,
  type TailoringEvidenceArtifact,
  type TailoringEvidenceSummary,
  type TailoringMatrixQuery,
  TailoringSchemeCreateRequestSchema,
  TailoringSchemePathSchema,
  type TailoringSchemeAdministration,
} from '@forgeops/shared';

import { ForgeOpsError } from '../common/http/forgeops-error';
import { PolicyService } from '../policy/policy.service';
import { sha256Hex } from './matrix-revision-artifacts';
import { planRequirementImport } from './requirement-import';
import {
  TAILORING_STORE,
  type MatrixRevisionArtifactDownload,
  type NarrativeDocumentArtifactDownload,
  type TailoringStore,
} from './tailoring.store';

/**
 * T1 of the tailoring workbench ([D-0042]): getting an authoritative requirement
 * set into the matrix.
 *
 * The service owns authorization, the decision to accept or refuse an import,
 * and the audit record. Row-level validation lives in `planRequirementImport`,
 * which needs no database and is tested without one.
 */
@Injectable()
export class TailoringService {
  constructor(
    @Inject(TAILORING_STORE)
    private readonly store: TailoringStore,
    @Inject(PolicyService)
    private readonly policy: PolicyService,
  ) {}

  /**
   * Import a prepared structured requirement set.
   *
   * This command is intentionally not an HTTP controller body. The caller is
   * the trusted ingestion boundary which parsed the source bytes and computed
   * `sourceFileSha256` from those same bytes ([D-0044]); accepting rows and a
   * digest independently from a browser would make source provenance
   * unverifiable.
   *
   * Order matters and is deliberate: authorize, then confirm the revision is
   * this tenant's, then check whether these bytes have already been imported,
   * and only then plan. Planning first would let an unauthorized caller learn
   * whether a revision exists from how long the refusal took, and would do the
   * work of validating a file nobody was allowed to submit.
   */
  async importRequirements(
    principal: AuthenticatedPrincipal,
    request: RequirementImportEnvelope,
  ): Promise<RequirementImportResult> {
    this.authorize(principal, 'tailoring.requirements.import');

    // Validate the provenance-bearing command envelope here, but leave each
    // raw row to the planner. A malformed file is an expected import refusal;
    // validating nested rows at this boundary would discard its useful
    // spreadsheet row numbers in favor of one generic BAD_REQUEST.
    const parsed = RequirementImportEnvelopeSchema.safeParse(request);

    if (!parsed.success) {
      throw new ForgeOpsError('BAD_REQUEST', 'The import request is not well formed.');
    }

    const { documentRevisionId, sourceFileSha256, sourceFileName, rows } = parsed.data;

    const revision = await this.store.findDocumentRevision(
      principal.organizationId,
      documentRevisionId,
    );

    if (revision === null) {
      // Same error whether the revision belongs to another tenant or does not
      // exist. Distinguishing them would answer "does org B have a revision
      // with this id" to anyone who asks.
      throw new ForgeOpsError('NOT_FOUND', 'The source document revision is unavailable.');
    }

    const existing = await this.store.findRequirementSetByFileHash(
      principal.organizationId,
      documentRevisionId,
      sourceFileSha256,
    );

    if (existing !== null) {
      // Re-importing the same bytes is a no-op, not an error and not a second
      // copy. Someone retrying after a timeout should get the same answer, and
      // the count tells them the first attempt landed.
      return {
        accepted: true,
        documentRevisionId,
        sourceFileSha256,
        importedCount: existing.requirementCount,
        alreadyImported: true,
        problems: [],
      };
    }

    const plan = planRequirementImport(rows);

    if (!plan.accepted) {
      // Nothing is written. An import takes every row or none, so the caller
      // fixes the file and resubmits rather than reconciling a partial matrix
      // against a source they can no longer diff it with.
      return {
        accepted: false,
        documentRevisionId,
        sourceFileSha256,
        importedCount: 0,
        alreadyImported: false,
        problems: plan.problems,
      };
    }

    return this.store.createRequirementSet({
      organizationId: principal.organizationId,
      documentRevisionId,
      sourceFileSha256,
      sourceFileName,
      importedByPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      requirements: plan.requirements,
    });
  }

  async listRequirements(
    principal: AuthenticatedPrincipal,
    requirementSetId: string,
  ): Promise<SourceRequirement[]> {
    this.authorize(principal, 'tailoring.requirements.read');

    return this.store.listRequirements(principal.organizationId, requirementSetId);
  }

  /**
   * Lists available frozen corpora without choosing one for the caller. A
   * project can legitimately be assessed against more than one corpus.
   */
  async requirementSets(
    principal: AuthenticatedPrincipal,
    projectId: string,
  ): Promise<RequirementSetSummary[]> {
    this.authorize(principal, 'tailoring.requirements.read');

    return this.store.listRequirementSets(principal.organizationId, projectId);
  }

  /**
   * Read one explicitly selected source corpus in the context of one project.
   * Requirement-set selection is not inferred from a project because the data
   * model deliberately permits several authoritative corpora per project.
   */
  async matrix(
    principal: AuthenticatedPrincipal,
    query: TailoringMatrixQuery,
  ): Promise<MatrixRow[]> {
    this.authorize(principal, 'tailoring.requirements.read');

    return this.store.matrix(principal.organizationId, query);
  }

  /**
   * Freeze the exact status of one explicitly selected matrix. This makes no
   * assertion that all rows are decided or all gaps are closed; the database
   * materializes those visible states faithfully under Repeatable Read.
   */
  async freezeMatrixRevision(
    principal: AuthenticatedPrincipal,
    request: unknown,
  ): Promise<MatrixRevision> {
    this.authorize(principal, 'tailoring.matrix_revisions.freeze');

    const parsed = MatrixRevisionFreezeRequestSchema.safeParse(request);

    if (!parsed.success) {
      throw new ForgeOpsError('BAD_REQUEST', 'The matrix revision selector is not well formed.');
    }

    const result = await this.store.freezeMatrixRevision({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      request: parsed.data,
    });

    if (result.kind === 'NOT_FOUND') {
      throw new ForgeOpsError('NOT_FOUND', 'The selected matrix is unavailable.');
    }

    return result.revision;
  }

  async listMatrixRevisions(
    principal: AuthenticatedPrincipal,
    request: unknown,
  ): Promise<MatrixRevision[]> {
    this.authorize(principal, 'tailoring.matrix_revisions.export');

    const parsed = MatrixRevisionListQuerySchema.safeParse(request);

    if (!parsed.success) {
      throw new ForgeOpsError('BAD_REQUEST', 'The matrix revision selector is not well formed.');
    }

    return this.store.listMatrixRevisions(principal.organizationId, parsed.data);
  }

  async findMatrixRevision(
    principal: AuthenticatedPrincipal,
    request: unknown,
  ): Promise<MatrixRevision> {
    this.authorize(principal, 'tailoring.matrix_revisions.export');

    const parsed = MatrixRevisionPathSchema.safeParse(request);

    if (!parsed.success) {
      throw new ForgeOpsError('BAD_REQUEST', 'The matrix revision selector is not well formed.');
    }

    const revision = await this.store.findMatrixRevision(
      principal.organizationId,
      parsed.data.matrixRevisionId,
    );

    if (revision === null) {
      throw new ForgeOpsError('NOT_FOUND', 'The matrix revision is unavailable.');
    }

    return revision;
  }

  async findMatrixRevisionArtifact(
    principal: AuthenticatedPrincipal,
    request: unknown,
  ): Promise<MatrixRevisionArtifactDownload> {
    this.authorize(principal, 'tailoring.matrix_revisions.export');

    const parsed = MatrixRevisionArtifactPathSchema.safeParse(request);

    if (!parsed.success) {
      throw new ForgeOpsError(
        'BAD_REQUEST',
        'The matrix revision artifact selector is not well formed.',
      );
    }

    const artifact = await this.store.findMatrixRevisionArtifact(
      principal.organizationId,
      parsed.data.matrixRevisionId,
      parsed.data.format,
    );

    if (artifact === null) {
      throw new ForgeOpsError('NOT_FOUND', 'The matrix revision artifact is unavailable.');
    }

    // A database trigger makes a mismatch unreachable through normal writes,
    // but downloads must fail closed if a corrupted row or another store
    // implementation ever violates the exact-byte contract.
    if (sha256Hex(artifact.content) !== artifact.artifact.contentSha256) {
      throw new ForgeOpsError(
        'INTERNAL',
        'The stored matrix revision artifact failed integrity verification.',
      );
    }

    return artifact;
  }

  /**
   * Narrative documents ([D-0051]) start from a frozen revision, never from
   * the live matrix. Reading is open to program/project management as well;
   * authoring is the engineering roles' act, and neither action grants any
   * assessment authority over the frozen record.
   */
  async findNarrativeDocumentDraft(
    principal: AuthenticatedPrincipal,
    request: unknown,
  ): Promise<NarrativeDocumentDraft> {
    this.authorize(principal, 'tailoring.narrative_documents.read');

    const parsed = NarrativeDocumentSelectorSchema.safeParse(request);
    if (!parsed.success) {
      throw new ForgeOpsError('BAD_REQUEST', 'The narrative document selector is not well formed.');
    }

    const draft = await this.store.findNarrativeDocumentDraft(
      principal.organizationId,
      parsed.data.matrixRevisionId,
      parsed.data.kind,
    );
    if (draft === null) {
      throw new ForgeOpsError('NOT_FOUND', 'The narrative document draft is unavailable.');
    }

    return draft;
  }

  /** Idempotently opens the one human-authored draft of a kind for a frozen report. */
  async createNarrativeDocumentDraft(
    principal: AuthenticatedPrincipal,
    request: unknown,
  ): Promise<NarrativeDocumentDraft> {
    this.authorize(principal, 'tailoring.narrative_documents.manage');

    const parsed = NarrativeDocumentCreateRequestSchema.safeParse(request);
    if (!parsed.success) {
      throw new ForgeOpsError('BAD_REQUEST', 'The narrative document selector is not well formed.');
    }

    const result = await this.store.createNarrativeDocumentDraft({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      matrixRevisionId: parsed.data.matrixRevisionId,
      kind: parsed.data.kind,
    });

    if (result.kind === 'NOT_FOUND') {
      throw new ForgeOpsError('NOT_FOUND', 'The frozen matrix revision is unavailable.');
    }

    return result.draft;
  }

  /**
   * An edit advances the draft version and stores a new DOCX; it cannot alter
   * the MatrixRevision's captured assessment, evidence, gaps, or status, and
   * it may only reference requirements and gaps the frozen revision contains.
   */
  async updateNarrativeDocumentDraft(
    principal: AuthenticatedPrincipal,
    narrativeDocumentDraftId: string,
    request: unknown,
  ): Promise<NarrativeDocumentDraft> {
    this.authorize(principal, 'tailoring.narrative_documents.manage');

    const draftPath = NarrativeDocumentDraftPathSchema.safeParse({ narrativeDocumentDraftId });
    const parsed = NarrativeDocumentUpdateRequestSchema.safeParse(request);
    if (!draftPath.success || !parsed.success) {
      throw new ForgeOpsError('BAD_REQUEST', 'The narrative document update is not well formed.');
    }

    const result = await this.store.updateNarrativeDocumentDraft({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      narrativeDocumentDraftId: draftPath.data.narrativeDocumentDraftId,
      request: parsed.data,
    });
    if (result.kind === 'NOT_FOUND') {
      throw new ForgeOpsError('NOT_FOUND', 'The narrative document draft is unavailable.');
    }
    if (result.kind === 'VERSION_CONFLICT') {
      throw new ForgeOpsError(
        'VERSION_CONFLICT',
        'This narrative document draft has changed; reload it before retrying.',
        { currentVersion: result.currentVersion },
      );
    }
    if (result.kind === 'KIND_MISMATCH') {
      throw new ForgeOpsError(
        'BAD_REQUEST',
        'The narrative document content does not match the draft kind.',
      );
    }
    if (result.kind === 'INVALID_REFERENCE') {
      throw new ForgeOpsError('BAD_REQUEST', result.message);
    }

    return result.draft;
  }

  async findNarrativeDocumentArtifact(
    principal: AuthenticatedPrincipal,
    request: unknown,
  ): Promise<NarrativeDocumentArtifactDownload> {
    this.authorize(principal, 'tailoring.narrative_documents.read');

    const parsed = NarrativeDocumentArtifactPathSchema.safeParse(request);
    if (!parsed.success) {
      throw new ForgeOpsError(
        'BAD_REQUEST',
        'The narrative document artifact selector is not well formed.',
      );
    }

    const artifact = await this.store.findNarrativeDocumentArtifact(
      principal.organizationId,
      parsed.data.narrativeDocumentDraftId,
      parsed.data.version,
    );
    if (artifact === null) {
      throw new ForgeOpsError('NOT_FOUND', 'The narrative document artifact is unavailable.');
    }
    if (sha256Hex(artifact.content) !== artifact.artifact.contentSha256) {
      throw new ForgeOpsError(
        'INTERNAL',
        'The stored narrative document artifact failed integrity verification.',
      );
    }

    return artifact;
  }

  async assessmentHistory(
    principal: AuthenticatedPrincipal,
    query: TailoringAssessmentHistoryQuery,
  ): Promise<TailoringAssessment[]> {
    this.authorize(principal, 'tailoring.requirements.read');

    return this.store.assessmentHistory(
      principal.organizationId,
      query.projectId,
      query.sourceRequirementId,
    );
  }

  async statusAxisHistory(
    principal: AuthenticatedPrincipal,
    query: RequirementStatusAxisHistoryQuery,
  ): Promise<RequirementStatusAxisRecord[]> {
    this.authorize(principal, 'tailoring.requirements.read');

    const parsed = RequirementStatusAxisHistoryQuerySchema.safeParse(query);

    if (!parsed.success) {
      throw new ForgeOpsError('BAD_REQUEST', 'The status axis history query is not well formed.');
    }

    return this.store.statusAxisHistory(principal.organizationId, parsed.data);
  }

  /**
   * Create an immutable request to record a NOT_APPLICABLE assessment.
   * The returned id is the server-assigned assessment version token.
   * The exact proposed payload is digested here so the later authoritative
   * assessment can be proven to match the approved proposal.
   */
  async createApplicabilityRequest(
    principal: AuthenticatedPrincipal,
    request: unknown,
  ): Promise<TailoringApplicabilityRequest> {
    this.authorize(principal, 'tailoring.applicability.request');

    const parsed = TailoringApplicabilityRequestInputSchema.safeParse(request);
    if (!parsed.success) {
      throw new ForgeOpsError('BAD_REQUEST', 'The applicability request is not well formed.');
    }
    if (parsed.data.applicability !== 'NOT_APPLICABLE') {
      throw new ForgeOpsError(
        'BAD_REQUEST',
        'Applicability request path is only for NOT_APPLICABLE.',
      );
    }
    if (!parsed.data.rationale || parsed.data.rationale.trim().length === 0) {
      throw new ForgeOpsError(
        'BAD_REQUEST',
        'A rationale is required for a NOT_APPLICABLE request.',
      );
    }

    const schemeId = parsed.data.tailoringSchemeId ?? null;
    const code = parsed.data.code ?? null;
    const rationale = parsed.data.rationale.trim();
    const supersedesAssessmentId = parsed.data.supersedesAssessmentId ?? null;

    if (code !== null && schemeId !== null) {
      const selectedCode = await this.store.findTailoringCode(
        principal.organizationId,
        parsed.data.projectId,
        schemeId,
        code,
      );
      if (selectedCode === null) {
        throw new ForgeOpsError('BAD_REQUEST', 'The selected tailoring code is unavailable.');
      }
      if (selectedCode.requiresRationale && rationale.length === 0) {
        throw new ForgeOpsError('BAD_REQUEST', 'The selected tailoring code requires a rationale.');
      }
    } else if (schemeId !== null) {
      const selectedScheme = (
        await this.store.listTailoringSchemes(principal.organizationId, parsed.data.projectId)
      ).find((scheme) => scheme.id === schemeId);
      if (selectedScheme?.isActive !== true) {
        throw new ForgeOpsError('BAD_REQUEST', 'The selected tailoring code is unavailable.');
      }
    }

    // Canonical payload for digest must match the DB trigger exactly.
    const canonical = canonicalNotApplicablePayload({
      tailoringSchemeId: schemeId,
      code,
      rationale,
      supersedesAssessmentId,
    });
    const digest = createHash('sha256').update(canonical, 'utf8').digest('hex');

    const result = await this.store.createApplicabilityRequest({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      request: {
        ...parsed.data,
        tailoringSchemeId: schemeId,
        code,
        rationale,
        supersedesAssessmentId,
      },
      payloadDigest: digest,
    });

    if (result.kind === 'NOT_FOUND') {
      throw new ForgeOpsError('NOT_FOUND', 'The project or requirement is unavailable.');
    }
    if (result.kind === 'PREDECESSOR_CONFLICT') {
      throw new ForgeOpsError(
        'VERSION_CONFLICT',
        'This assessment has changed; reload the matrix before retrying.',
        { currentAssessmentId: result.currentAssessmentId },
      );
    }
    if (result.kind === 'CODE_UNAVAILABLE') {
      throw new ForgeOpsError('BAD_REQUEST', 'The selected tailoring code is unavailable.');
    }

    return result.request;
  }

  /**
   * Approve a pending NOT_APPLICABLE request.
   * Requires QUALITY_ENGINEER (already asserted by @RequireAction on the route).
   * Self-approval is rejected here and at the DB layer.
   */
  async approveApplicabilityRequest(
    principal: AuthenticatedPrincipal,
    requestId: string,
  ): Promise<TailoringApplicabilityApproval> {
    this.authorize(principal, 'tailoring.applicability.approve');

    const path = TailoringApplicabilityRequestPathSchema.safeParse({ requestId });
    if (!path.success) {
      throw new ForgeOpsError('BAD_REQUEST', 'The request id is not well formed.');
    }

    const result = await this.store.approveApplicabilityRequest({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      requestId: path.data.requestId,
    });

    if (result.kind === 'NOT_FOUND') {
      throw new ForgeOpsError('NOT_FOUND', 'The applicability request is unavailable.');
    }
    if (result.kind === 'SELF_APPROVAL') {
      throw new ForgeOpsError(
        'FORBIDDEN',
        'Self-approval of a NOT_APPLICABLE request is not permitted.',
      );
    }
    if (result.kind === 'ALREADY_APPROVED') {
      throw new ForgeOpsError(
        'VERSION_CONFLICT',
        'This applicability request has already been approved.',
      );
    }
    if (result.kind === 'APPROVER_INELIGIBLE') {
      throw new ForgeOpsError(
        'FORBIDDEN',
        'NOT_APPLICABLE approval requires an active QUALITY_ENGINEER.',
      );
    }

    return result.approval;
  }

  async recordStatusAxis(
    principal: AuthenticatedPrincipal,
    request: unknown,
  ): Promise<RequirementStatusAxisRecord> {
    this.authorize(principal, 'tailoring.status_axes.record');

    const parsed = RequirementStatusAxisInputSchema.safeParse(request);

    if (!parsed.success) {
      throw new ForgeOpsError('BAD_REQUEST', 'The requirement status update is not well formed.');
    }

    const result = await this.store.recordStatusAxis({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      request: parsed.data,
    });

    if (result.kind === 'NOT_FOUND') {
      throw new ForgeOpsError('NOT_FOUND', 'The requirement status cell is unavailable.');
    }

    if (result.kind === 'PREDECESSOR_CONFLICT') {
      throw new ForgeOpsError(
        'VERSION_CONFLICT',
        'This requirement status has changed; reload the matrix before retrying.',
        { currentAxisVersionId: result.currentAxisVersionId },
      );
    }

    return result.axis;
  }

  /**
   * Record a new adjudication or explicitly supersede the current one.
   *
   * This validation remains here rather than using the controller's generic
   * parser: a refined Zod failure carries the reason an auditor needs (a
   * missing rationale), while `parseRequest` deliberately reduces malformed
   * transport payloads to a generic HTTP error.
   */
  async recordAssessment(
    principal: AuthenticatedPrincipal,
    request: unknown,
  ): Promise<TailoringAssessment> {
    this.authorize(principal, 'tailoring.assessments.record');

    const parsed = TailoringAssessmentInputSchema.safeParse(request);

    if (!parsed.success) {
      // This exact message is emitted only by the shared assessment schema's
      // not-applicable rationale refinement. Checking the schema-owned
      // diagnostic rather than reinterpreting its path keeps the service's
      // public error stable even if Zod adds another issue for the same input.
      const rationaleRequired = parsed.error.issues.some(
        (issue) => issue.message === 'a rationale is required when ruling a requirement out',
      );

      throw new ForgeOpsError(
        'BAD_REQUEST',
        rationaleRequired
          ? 'A rationale is required when ruling a requirement out.'
          : 'The assessment is not well formed.',
      );
    }

    if (parsed.data.code === null && parsed.data.tailoringSchemeId !== null) {
      // A scheme is still an asserted vocabulary choice when a human clears a
      // code. Resolve it before the write so an inactive historical scheme
      // cannot become a new manual code-free assessment. Code-bearing writes
      // deliberately defer the inactive-scheme decision to the store: only
      // the transaction can tell whether this is the exact current historic
      // pair being retained during a supersession.
      const selectedScheme = (
        await this.store.listTailoringSchemes(principal.organizationId, parsed.data.projectId)
      ).find((scheme) => scheme.id === parsed.data.tailoringSchemeId);

      if (selectedScheme?.isActive !== true) {
        throw new ForgeOpsError('BAD_REQUEST', 'The selected tailoring code is unavailable.');
      }
    }

    if (parsed.data.code !== null && parsed.data.tailoringSchemeId !== null) {
      const code = await this.store.findTailoringCode(
        principal.organizationId,
        parsed.data.projectId,
        parsed.data.tailoringSchemeId,
        parsed.data.code,
      );

      if (code === null) {
        // Do not distinguish a foreign project/scheme from an unknown code:
        // neither is a selectable semantic for this caller's assessment.
        throw new ForgeOpsError('BAD_REQUEST', 'The selected tailoring code is unavailable.');
      }

      if (code.requiresRationale && parsed.data.rationale === null) {
        throw new ForgeOpsError('BAD_REQUEST', 'The selected tailoring code requires a rationale.');
      }

      if (code.requiresEvidence && parsed.data.evidence.length === 0) {
        throw new ForgeOpsError(
          'BAD_REQUEST',
          'The selected tailoring code requires at least one evidence link.',
        );
      }
    }

    const result = await this.store.recordAssessment({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      assessment: parsed.data,
    });

    if (result.kind === 'NOT_FOUND') {
      // A project or source requirement outside the caller's tenant is
      // deliberately indistinguishable from one which never existed.
      throw new ForgeOpsError('NOT_FOUND', 'The tailoring matrix cell is unavailable.');
    }

    if (result.kind === 'CODE_UNAVAILABLE') {
      // A scheme may be historical only when the person is deliberately
      // retaining the current assessment's exact pair. Do not disclose
      // whether another inactive scheme or code exists for the project.
      throw new ForgeOpsError('BAD_REQUEST', 'The selected tailoring code is unavailable.');
    }

    if (result.kind === 'EVIDENCE_UNAVAILABLE') {
      throw new ForgeOpsError(
        'BAD_REQUEST',
        'Each evidence artifact must be a released, obsolete, or release-provenance archived revision.',
      );
    }

    if (result.kind === 'CONTEXT_LIMIT_EXCEEDED') {
      throw new ForgeOpsError(
        'BAD_REQUEST',
        'A requirement cannot have more than 100 linked evidence summaries for an adjudication context.',
      );
    }

    if (result.kind === 'PREDECESSOR_CONFLICT') {
      throw new ForgeOpsError(
        'VERSION_CONFLICT',
        'This assessment has changed; reload the matrix before retrying.',
        { currentAssessmentId: result.currentAssessmentId },
      );
    }
    if (result.kind === 'NA_APPROVAL_REQUIRED') {
      throw new ForgeOpsError(
        'FORBIDDEN',
        'A NOT_APPLICABLE assessment requires an approved independent applicability request.',
      );
    }

    return result.assessment;
  }

  async listTailoringSchemes(
    principal: AuthenticatedPrincipal,
    projectId: string,
  ): Promise<TailoringSchemeAdministration[]> {
    this.authorize(principal, 'tailoring.requirements.read');

    return this.store.listTailoringSchemes(principal.organizationId, projectId);
  }

  async createTailoringScheme(
    principal: AuthenticatedPrincipal,
    request: unknown,
  ): Promise<TailoringSchemeAdministration> {
    this.authorize(principal, 'tailoring.schemes.manage');

    const parsed = TailoringSchemeCreateRequestSchema.safeParse(request);

    if (!parsed.success) {
      throw new ForgeOpsError('BAD_REQUEST', 'The tailoring scheme is not well formed.');
    }

    const scheme = await this.store.createTailoringScheme({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      request: parsed.data,
    });

    if (scheme === null) {
      throw new ForgeOpsError('NOT_FOUND', 'The project is unavailable.');
    }

    return scheme;
  }

  async activateTailoringScheme(
    principal: AuthenticatedPrincipal,
    request: unknown,
  ): Promise<TailoringSchemeAdministration> {
    this.authorize(principal, 'tailoring.schemes.manage');

    const parsed = TailoringSchemePathSchema.safeParse(request);

    if (!parsed.success) {
      throw new ForgeOpsError('BAD_REQUEST', 'The tailoring scheme selector is not well formed.');
    }

    const result = await this.store.activateTailoringScheme({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      projectId: parsed.data.projectId,
      tailoringSchemeId: parsed.data.tailoringSchemeId,
    });

    if (result.kind === 'NOT_FOUND') {
      throw new ForgeOpsError('NOT_FOUND', 'The tailoring scheme is unavailable.');
    }

    return result.scheme;
  }

  async recordProjectScopeClaim(
    principal: AuthenticatedPrincipal,
    request: unknown,
  ): Promise<ProjectScopeClaim> {
    this.authorize(principal, 'tailoring.scope_claims.record');

    const parsed = ProjectScopeClaimCreateRequestSchema.safeParse(request);

    if (!parsed.success) {
      throw new ForgeOpsError('BAD_REQUEST', 'The scope claim is not well formed.');
    }

    const claim = await this.store.recordProjectScopeClaim({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      request: parsed.data,
    });

    if (claim === null) {
      throw new ForgeOpsError('NOT_FOUND', 'The project or source requirement is unavailable.');
    }

    return claim;
  }

  async listEvidenceArtifacts(
    principal: AuthenticatedPrincipal,
  ): Promise<TailoringEvidenceArtifact[]> {
    this.authorize(principal, 'tailoring.requirements.read');

    return this.store.listEvidenceArtifacts(principal.organizationId);
  }

  async recordEvidence(
    principal: AuthenticatedPrincipal,
    tailoringAssessmentId: string,
    request: unknown,
  ): Promise<TailoringEvidenceSummary> {
    this.authorize(principal, 'tailoring.evidence.record');

    const parsed = TailoringEvidenceCreateRequestSchema.safeParse(request);

    if (!parsed.success) {
      throw new ForgeOpsError('BAD_REQUEST', 'The evidence link is not well formed.');
    }

    const result = await this.store.recordEvidence({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      tailoringAssessmentId,
      request: parsed.data,
    });

    if (result.kind === 'NOT_FOUND') {
      throw new ForgeOpsError('NOT_FOUND', 'The assessment or evidence artifact is unavailable.');
    }
    if (result.kind === 'CONTEXT_LIMIT_EXCEEDED') {
      throw new ForgeOpsError(
        'BAD_REQUEST',
        'A requirement cannot have more than 100 linked evidence summaries for an adjudication context.',
      );
    }

    return result.evidence;
  }

  async listGaps(principal: AuthenticatedPrincipal, projectId: string): Promise<Gap[]> {
    this.authorize(principal, 'tailoring.requirements.read');

    return this.store.listGaps(principal.organizationId, projectId);
  }

  async linkGapWorkItem(
    principal: AuthenticatedPrincipal,
    gapId: string,
    request: unknown,
  ): Promise<GapWorkItem> {
    this.authorize(principal, 'tailoring.gaps.link_closure_action');

    const parsed = GapWorkItemCreateRequestSchema.safeParse(request);

    if (!parsed.success) {
      throw new ForgeOpsError('BAD_REQUEST', 'The closure-action link is not well formed.');
    }

    const result = await this.store.linkGapWorkItem({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      gapId,
      request: parsed.data,
    });

    if (result.kind === 'NOT_FOUND') {
      throw new ForgeOpsError('NOT_FOUND', 'The gap or work item is unavailable.');
    }

    if (result.kind === 'NOT_LINKABLE') {
      throw new ForgeOpsError(
        'CONFLICT',
        result.reason === 'WORK_ITEM_CANCELLED'
          ? 'A cancelled work item cannot be linked as a closure action.'
          : 'Closure actions may be linked only to an open gap.',
      );
    }

    return result.link;
  }

  async closeGap(principal: AuthenticatedPrincipal, gapId: string, request: unknown): Promise<Gap> {
    this.authorize(principal, 'tailoring.gaps.close');

    const parsed = GapCloseRequestSchema.safeParse(request);

    if (!parsed.success) {
      throw new ForgeOpsError('BAD_REQUEST', 'The gap closure is not well formed.');
    }

    const result = await this.store.closeGap({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      gapId,
      request: parsed.data,
    });

    if (result.kind === 'NOT_FOUND') {
      throw new ForgeOpsError('NOT_FOUND', 'The gap is unavailable.');
    }

    if (result.kind === 'NOT_CLOSABLE') {
      throw new ForgeOpsError(
        'CONFLICT',
        'The gap remains open until every closure action is closed and any required external acceptance is recorded.',
      );
    }

    return result.gap;
  }

  /**
   * Fail-closed, through the central policy service (invariant 3). No inline
   * permission checks, and no controller deciding for itself.
   */
  private authorize(
    principal: AuthenticatedPrincipal,
    action: Parameters<PolicyService['authorize']>[0]['action'],
  ): void {
    this.policy.authorize({
      principal,
      action,
      resource: { organizationId: principal.organizationId },
    });
  }
}
