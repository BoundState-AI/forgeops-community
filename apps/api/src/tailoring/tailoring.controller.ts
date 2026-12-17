// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  StreamableFile,
} from '@nestjs/common';
import {
  ExtractionRunPathSchema,
  GapCloseRequestSchema,
  GapPathSchema,
  GapWorkItemCreateRequestSchema,
  MatrixRevisionArtifactPathSchema,
  MatrixRevisionPathSchema,
  NarrativeDocumentArtifactPathSchema,
  NarrativeDocumentDraftPathSchema,
  NarrativeDocumentSelectorSchema,
  type NarrativeDocumentDraft,
  RequirementCandidatePathSchema,
  type ExtractionPromotionResult,
  type ExtractionReview,
  type ExtractionRunWithCandidates,
  type ExtractionRunPage,
  ProjectScopeClaimCreateRequestSchema,
  TailoringAssessmentPathSchema,
  TailoringAssessmentHistoryQuerySchema,
  RequirementStatusAxisHistoryQuerySchema,
  TailoringApplicabilityRequestPathSchema,
  TailoringAssistantRequestSchema,
  TailoringEvidenceCreateRequestSchema,
  TailoringMatrixQuerySchema,
  TailoringRequirementSetListQuerySchema,
  TailoringSchemeCreateRequestSchema,
  TailoringSchemePathSchema,
  type AssistantDisposition,
  type AssistantRun,
  type AuthenticatedPrincipal,
  type Gap,
  type GapWorkItem,
  type MatrixRevision,
  type MatrixRow,
  type ProjectScopeClaim,
  type RequirementCandidate,
  type RequirementCandidateDisposition,
  type RequirementSetSummary,
  type TailoringAssessment,
  type RequirementStatusAxisRecord,
  type TailoringApplicabilityRequest,
  type TailoringApplicabilityApproval,
  type TailoringEvidenceArtifact,
  type TailoringEvidenceSummary,
  type TailoringSchemeAdministration,
} from '@forgeops/shared';

import { parseRequest } from '../common/http/request-validation';
import { CurrentPrincipal } from '../identity/current-principal.decorator';
import { RequireAction } from '../policy/require-action.decorator';
import { ExtractionService } from './extraction.service';
import { TailoringAssistantService } from './tailoring-assistant.service';
import { TailoringService } from './tailoring.service';

type TailoringOperations = Pick<
  TailoringService,
  | 'activateTailoringScheme'
  | 'assessmentHistory'
  | 'statusAxisHistory'
  | 'closeGap'
  | 'createTailoringScheme'
  | 'linkGapWorkItem'
  | 'listEvidenceArtifacts'
  | 'listGaps'
  | 'listMatrixRevisions'
  | 'listTailoringSchemes'
  | 'matrix'
  | 'findMatrixRevision'
  | 'findMatrixRevisionArtifact'
  | 'findNarrativeDocumentArtifact'
  | 'findNarrativeDocumentDraft'
  | 'createNarrativeDocumentDraft'
  | 'updateNarrativeDocumentDraft'
  | 'freezeMatrixRevision'
  | 'recordAssessment'
  | 'recordStatusAxis'
  | 'recordEvidence'
  | 'recordProjectScopeClaim'
  | 'requirementSets'
  | 'createApplicabilityRequest'
  | 'approveApplicabilityRequest'
>;

type TailoringAssistantOperations = Pick<
  TailoringAssistantService,
  'assist' | 'disposition' | 'findRun'
>;

const AssistantRunPathSchema = TailoringAssistantRequestSchema.pick({ projectId: true }).transform(
  ({ projectId }) => ({ assistantRunId: projectId }),
);

/**
 * The routed tailoring surface deliberately starts with matrix reads, human
 * assessments, and the administration required to make their code semantics
 * operational. Structured import remains a prepared internal command until
 * its public boundary can hash and parse the same uploaded bytes; a JSON route
 * that merely trusts a caller-supplied digest would make provenance a claim
 * rather than a record.
 */
@Controller('tailoring')
export class TailoringController {
  constructor(
    @Inject(TailoringService)
    private readonly tailoring: TailoringOperations,
    @Inject(TailoringAssistantService)
    private readonly assistant: TailoringAssistantOperations,
    @Inject(ExtractionService)
    private readonly extraction: ExtractionService,
  ) {}

  @Post('extraction-runs')
  @RequireAction('tailoring.extraction.request')
  requestExtraction(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Body() body: unknown,
  ): Promise<ExtractionRunWithCandidates> {
    return this.extraction.requestExtraction(principal, body);
  }

  @Get('extraction-runs')
  @RequireAction('tailoring.extraction.read')
  listExtractionRuns(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query() query: unknown,
  ): Promise<ExtractionRunPage> {
    return this.extraction.listExtractionRuns(principal, query);
  }

  @Get('extraction-runs/:extractionRunId')
  @RequireAction('tailoring.extraction.read')
  findExtractionRun(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('extractionRunId') extractionRunId: string,
  ): Promise<ExtractionRunWithCandidates> {
    return this.extraction.findExtractionRun(
      principal,
      parseRequest(ExtractionRunPathSchema, { extractionRunId }),
    );
  }

  /**
   * Canonical durable polling hop — one provider status lookup.
   */
  @Post('extraction-runs/:extractionRunId/refresh')
  @RequireAction('tailoring.extraction.request')
  refreshExtractionRun(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('extractionRunId') extractionRunId: string,
  ): Promise<ExtractionRunWithCandidates> {
    return this.extraction.refreshExtractionRun(
      principal,
      parseRequest(ExtractionRunPathSchema, { extractionRunId }),
    );
  }

  /**
   * @deprecated Alias of `refreshExtractionRun` — identical service method.
   */
  @Post('extraction-runs/:extractionRunId/complete')
  @RequireAction('tailoring.extraction.request')
  completeExtractionRun(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('extractionRunId') extractionRunId: string,
  ): Promise<ExtractionRunWithCandidates> {
    return this.extraction.completeExtractionRun(
      principal,
      parseRequest(ExtractionRunPathSchema, { extractionRunId }),
    );
  }

  @Post('extraction-runs/:extractionRunId/cancel')
  @RequireAction('tailoring.extraction.request')
  cancelExtractionRun(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('extractionRunId') extractionRunId: string,
  ): Promise<ExtractionRunWithCandidates> {
    return this.extraction.cancelExtractionRun(
      principal,
      parseRequest(ExtractionRunPathSchema, { extractionRunId }),
    );
  }

  @Get('extraction-runs/:extractionRunId/review')
  @RequireAction('tailoring.extraction.read')
  getExtractionReview(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('extractionRunId') extractionRunId: string,
  ): Promise<ExtractionReview> {
    return this.extraction.getReview(
      principal,
      parseRequest(ExtractionRunPathSchema, { extractionRunId }),
    );
  }

  @Post('candidates/:requirementCandidateId/dispositions')
  @RequireAction('tailoring.extraction.disposition')
  recordCandidateDisposition(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('requirementCandidateId') requirementCandidateId: string,
    @Body() body: unknown,
  ): Promise<RequirementCandidateDisposition> {
    return this.extraction.recordDisposition(
      principal,
      parseRequest(RequirementCandidatePathSchema, { requirementCandidateId }),
      body,
    );
  }

  @Post('extraction-runs/:extractionRunId/human-candidates')
  @RequireAction('tailoring.extraction.disposition')
  addHumanCandidate(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('extractionRunId') extractionRunId: string,
    @Body() body: unknown,
  ): Promise<RequirementCandidate> {
    return this.extraction.addHumanCandidate(
      principal,
      parseRequest(ExtractionRunPathSchema, { extractionRunId }),
      body,
    );
  }

  @Post('extraction-runs/:extractionRunId/attest-empty')
  @RequireAction('tailoring.extraction.attest_empty')
  attestEmptyExtractionRun(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('extractionRunId') extractionRunId: string,
    @Body() body: unknown,
  ) {
    return this.extraction.attestEmptyExtractionRun(
      principal,
      parseRequest(ExtractionRunPathSchema, { extractionRunId }),
      body,
    );
  }

  @Post('extraction-runs/:extractionRunId/promote')
  @RequireAction('tailoring.extraction.promote')
  promoteExtractionRun(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('extractionRunId') extractionRunId: string,
  ): Promise<ExtractionPromotionResult> {
    return this.extraction.promoteExtractionRun(
      principal,
      parseRequest(ExtractionRunPathSchema, { extractionRunId }),
    );
  }

  @Post('applicability-requests')
  @RequireAction('tailoring.applicability.request')
  createApplicabilityRequest(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Body() body: unknown,
  ): Promise<TailoringApplicabilityRequest> {
    return this.tailoring.createApplicabilityRequest(principal, body);
  }

  @Post('applicability-requests/:requestId/approvals')
  @RequireAction('tailoring.applicability.approve')
  approveApplicabilityRequest(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('requestId') requestId: string,
  ): Promise<TailoringApplicabilityApproval> {
    return this.tailoring.approveApplicabilityRequest(
      principal,
      parseRequest(TailoringApplicabilityRequestPathSchema, { requestId }).requestId,
    );
  }

  @Get('projects/:projectId/requirement-sets')
  @RequireAction('tailoring.requirements.read')
  requirementSets(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('projectId') projectId: string,
  ): Promise<RequirementSetSummary[]> {
    return this.tailoring.requirementSets(
      principal,
      parseRequest(TailoringRequirementSetListQuerySchema, { projectId }).projectId,
    );
  }

  @Get('projects/:projectId/requirement-sets/:requirementSetId/matrix')
  @RequireAction('tailoring.requirements.read')
  matrix(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('projectId') projectId: string,
    @Param('requirementSetId') requirementSetId: string,
  ): Promise<MatrixRow[]> {
    return this.tailoring.matrix(
      principal,
      parseRequest(TailoringMatrixQuerySchema, { projectId, requirementSetId }),
    );
  }

  @Post('projects/:projectId/requirement-sets/:requirementSetId/matrix-revisions')
  @RequireAction('tailoring.matrix_revisions.freeze')
  freezeMatrixRevision(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('projectId') projectId: string,
    @Param('requirementSetId') requirementSetId: string,
  ): Promise<MatrixRevision> {
    return this.tailoring.freezeMatrixRevision(
      principal,
      parseRequest(TailoringMatrixQuerySchema, { projectId, requirementSetId }),
    );
  }

  @Get('projects/:projectId/requirement-sets/:requirementSetId/matrix-revisions')
  @RequireAction('tailoring.matrix_revisions.export')
  listMatrixRevisions(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('projectId') projectId: string,
    @Param('requirementSetId') requirementSetId: string,
  ): Promise<MatrixRevision[]> {
    return this.tailoring.listMatrixRevisions(
      principal,
      parseRequest(TailoringMatrixQuerySchema, { projectId, requirementSetId }),
    );
  }

  @Get('matrix-revisions/:matrixRevisionId')
  @RequireAction('tailoring.matrix_revisions.export')
  findMatrixRevision(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('matrixRevisionId') matrixRevisionId: string,
  ): Promise<MatrixRevision> {
    return this.tailoring.findMatrixRevision(
      principal,
      parseRequest(MatrixRevisionPathSchema, { matrixRevisionId }),
    );
  }

  @Get('matrix-revisions/:matrixRevisionId/artifacts/:format')
  @RequireAction('tailoring.matrix_revisions.export')
  async downloadMatrixRevisionArtifact(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('matrixRevisionId') matrixRevisionId: string,
    @Param('format') format: string,
  ): Promise<StreamableFile> {
    const artifact = await this.tailoring.findMatrixRevisionArtifact(
      principal,
      parseRequest(MatrixRevisionArtifactPathSchema, { matrixRevisionId, format }),
    );
    const extension = artifact.artifact.format.toLowerCase();
    const mediaType =
      artifact.artifact.format === 'CSV'
        ? 'text/csv; charset=utf-8'
        : artifact.artifact.format === 'DOCX'
          ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

    return new StreamableFile(Buffer.from(artifact.content), {
      type: mediaType,
      disposition: `attachment; filename="forgeops-matrix-revision-${artifact.artifact.matrixRevisionId}.${extension}"`,
    });
  }

  @Get('matrix-revisions/:matrixRevisionId/narrative-documents/:kind')
  @RequireAction('tailoring.narrative_documents.read')
  findNarrativeDocumentDraft(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('matrixRevisionId') matrixRevisionId: string,
    @Param('kind') kind: string,
  ): Promise<NarrativeDocumentDraft> {
    return this.tailoring.findNarrativeDocumentDraft(
      principal,
      parseRequest(NarrativeDocumentSelectorSchema, { matrixRevisionId, kind }),
    );
  }

  @Post('matrix-revisions/:matrixRevisionId/narrative-documents/:kind')
  @RequireAction('tailoring.narrative_documents.manage')
  createNarrativeDocumentDraft(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('matrixRevisionId') matrixRevisionId: string,
    @Param('kind') kind: string,
  ): Promise<NarrativeDocumentDraft> {
    return this.tailoring.createNarrativeDocumentDraft(
      principal,
      parseRequest(NarrativeDocumentSelectorSchema, { matrixRevisionId, kind }),
    );
  }

  @Patch('narrative-documents/:narrativeDocumentDraftId')
  @RequireAction('tailoring.narrative_documents.manage')
  updateNarrativeDocumentDraft(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('narrativeDocumentDraftId') narrativeDocumentDraftId: string,
    @Body() body: unknown,
  ): Promise<NarrativeDocumentDraft> {
    return this.tailoring.updateNarrativeDocumentDraft(
      principal,
      parseRequest(NarrativeDocumentDraftPathSchema, { narrativeDocumentDraftId })
        .narrativeDocumentDraftId,
      body,
    );
  }

  @Get('narrative-documents/:narrativeDocumentDraftId/artifacts/:version')
  @RequireAction('tailoring.narrative_documents.read')
  async downloadNarrativeDocumentArtifact(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('narrativeDocumentDraftId') narrativeDocumentDraftId: string,
    @Param('version') version: string,
  ): Promise<StreamableFile> {
    const artifact = await this.tailoring.findNarrativeDocumentArtifact(
      principal,
      parseRequest(NarrativeDocumentArtifactPathSchema, { narrativeDocumentDraftId, version }),
    );
    const kindSlug = artifact.kind.toLowerCase().replaceAll('_', '-');

    return new StreamableFile(Buffer.from(artifact.content), {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      disposition: `attachment; filename="forgeops-${kindSlug}-${artifact.artifact.narrativeDocumentDraftId}-v${artifact.artifact.version}.docx"`,
    });
  }

  @Get('projects/:projectId/requirements/:sourceRequirementId/assessments')
  @RequireAction('tailoring.requirements.read')
  assessmentHistory(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('projectId') projectId: string,
    @Param('sourceRequirementId') sourceRequirementId: string,
  ): Promise<TailoringAssessment[]> {
    return this.tailoring.assessmentHistory(
      principal,
      parseRequest(TailoringAssessmentHistoryQuerySchema, { projectId, sourceRequirementId }),
    );
  }

  @Post('assessments')
  @RequireAction('tailoring.assessments.record')
  recordAssessment(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Body() body: unknown,
  ): Promise<TailoringAssessment> {
    // The service parses this refined command so a missing required rationale
    // yields the usable domain error rather than the generic transport parser's
    // "Invalid request" response.
    return this.tailoring.recordAssessment(principal, body);
  }

  @Get('projects/:projectId/requirements/:sourceRequirementId/status-axes/:axis')
  @RequireAction('tailoring.requirements.read')
  statusAxisHistory(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('projectId') projectId: string,
    @Param('sourceRequirementId') sourceRequirementId: string,
    @Param('axis') axis: string,
  ): Promise<RequirementStatusAxisRecord[]> {
    return this.tailoring.statusAxisHistory(
      principal,
      parseRequest(RequirementStatusAxisHistoryQuerySchema, {
        projectId,
        sourceRequirementId,
        axis,
      }),
    );
  }

  @Post('status-axes')
  @RequireAction('tailoring.status_axes.record')
  recordStatusAxis(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Body() body: unknown,
  ): Promise<RequirementStatusAxisRecord> {
    return this.tailoring.recordStatusAxis(principal, body);
  }

  @Get('projects/:projectId/schemes')
  @RequireAction('tailoring.requirements.read')
  listTailoringSchemes(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('projectId') projectId: string,
  ): Promise<TailoringSchemeAdministration[]> {
    return this.tailoring.listTailoringSchemes(
      principal,
      parseRequest(TailoringRequirementSetListQuerySchema, { projectId }).projectId,
    );
  }

  @Post('schemes')
  @RequireAction('tailoring.schemes.manage')
  createTailoringScheme(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Body() body: unknown,
  ): Promise<TailoringSchemeAdministration> {
    return this.tailoring.createTailoringScheme(
      principal,
      parseRequest(TailoringSchemeCreateRequestSchema, body),
    );
  }

  @Post('projects/:projectId/schemes/:tailoringSchemeId/activate')
  @RequireAction('tailoring.schemes.manage')
  activateTailoringScheme(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('projectId') projectId: string,
    @Param('tailoringSchemeId') tailoringSchemeId: string,
  ): Promise<TailoringSchemeAdministration> {
    return this.tailoring.activateTailoringScheme(
      principal,
      parseRequest(TailoringSchemePathSchema, { projectId, tailoringSchemeId }),
    );
  }

  @Post('scope-claims')
  @RequireAction('tailoring.scope_claims.record')
  recordProjectScopeClaim(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Body() body: unknown,
  ): Promise<ProjectScopeClaim> {
    return this.tailoring.recordProjectScopeClaim(
      principal,
      parseRequest(ProjectScopeClaimCreateRequestSchema, body),
    );
  }

  @Get('evidence-artifacts')
  @RequireAction('tailoring.requirements.read')
  listEvidenceArtifacts(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ): Promise<TailoringEvidenceArtifact[]> {
    return this.tailoring.listEvidenceArtifacts(principal);
  }

  @Post('assessments/:tailoringAssessmentId/evidence')
  @RequireAction('tailoring.evidence.record')
  recordEvidence(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('tailoringAssessmentId') tailoringAssessmentId: string,
    @Body() body: unknown,
  ): Promise<TailoringEvidenceSummary> {
    return this.tailoring.recordEvidence(
      principal,
      parseRequest(TailoringAssessmentPathSchema, { tailoringAssessmentId }).tailoringAssessmentId,
      parseRequest(TailoringEvidenceCreateRequestSchema, body),
    );
  }

  @Get('projects/:projectId/gaps')
  @RequireAction('tailoring.requirements.read')
  listGaps(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('projectId') projectId: string,
  ): Promise<Gap[]> {
    return this.tailoring.listGaps(
      principal,
      parseRequest(TailoringRequirementSetListQuerySchema, { projectId }).projectId,
    );
  }

  @Post('gaps/:gapId/closure-actions')
  @RequireAction('tailoring.gaps.link_closure_action')
  linkGapWorkItem(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('gapId') gapId: string,
    @Body() body: unknown,
  ): Promise<GapWorkItem> {
    return this.tailoring.linkGapWorkItem(
      principal,
      parseRequest(GapPathSchema, { gapId }).gapId,
      parseRequest(GapWorkItemCreateRequestSchema, body),
    );
  }

  @Post('gaps/:gapId/close')
  @RequireAction('tailoring.gaps.close')
  closeGap(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('gapId') gapId: string,
    @Body() body: unknown,
  ): Promise<Gap> {
    return this.tailoring.closeGap(
      principal,
      parseRequest(GapPathSchema, { gapId }).gapId,
      parseRequest(GapCloseRequestSchema, body),
    );
  }

  /**
   * Starts a persisted, Terra-high advisory run. The body carries selectors and
   * optional human context only; source wording, scheme definitions, scope,
   * evidence, and the current assessment are always derived server-side.
   */
  @Post('assist')
  @RequireAction('tailoring.assistant.request')
  assist(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Body() body: unknown,
  ): Promise<AssistantRun> {
    return this.assistant.assist(principal, body);
  }

  @Get('assistant-runs/:assistantRunId')
  @RequireAction('tailoring.requirements.read')
  findAssistantRun(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('assistantRunId') assistantRunId: string,
  ): Promise<AssistantRun> {
    return this.assistant.findRun(
      principal,
      parseRequest(AssistantRunPathSchema, { projectId: assistantRunId }).assistantRunId,
    );
  }

  @Post('assistant-runs/:assistantRunId/disposition')
  @RequireAction('tailoring.assistant.disposition')
  disposition(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('assistantRunId') assistantRunId: string,
    @Body() body: unknown,
  ): Promise<AssistantDisposition> {
    return this.assistant.disposition(
      principal,
      parseRequest(AssistantRunPathSchema, { projectId: assistantRunId }).assistantRunId,
      body,
    );
  }
}
