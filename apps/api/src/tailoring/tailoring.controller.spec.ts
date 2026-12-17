// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { AuthenticatedPrincipal } from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import { ForgeOpsError } from '../common/http/forgeops-error';
import { REQUIRED_ACTION_METADATA } from '../policy/require-action.decorator';
import { TailoringController } from './tailoring.controller';
import type { TailoringService } from './tailoring.service';

const projectId = '0190f000-0000-7000-8000-000000000090';
const requirementSetId = '0190f000-0000-7000-8000-000000000091';
const sourceRequirementId = '0190f000-0000-7000-8000-000000000092';
const tailoringSchemeId = '0190f000-0000-7000-8000-000000000093';
const tailoringAssessmentId = '0190f000-0000-7000-8000-000000000094';
const gapId = '0190f000-0000-7000-8000-000000000095';
const artifactDocumentRevisionId = '0190f000-0000-7000-8000-000000000096';
const workItemId = '0190f000-0000-7000-8000-000000000097';
const matrixRevisionId = '0190f000-0000-7000-8000-000000000098';
const narrativeDocumentDraftId = '0190f000-0000-7000-8000-00000000009a';

const principal: AuthenticatedPrincipal = {
  organizationId: '0190f000-0000-7000-8000-000000000001',
  personId: '0190f000-0000-7000-8000-000000000021',
  sessionId: '0190f000-0000-7000-8000-000000000060',
  displayName: 'Erin Engineer',
  email: 'erin.engineer@synthetic.invalid',
  roleKeys: ['ENGINEER'],
  expiresAt: '2030-01-01T00:00:00.000Z',
};

function makeController() {
  const service = {
    requirementSets: vi.fn().mockResolvedValue([]),
    matrix: vi.fn().mockResolvedValue([]),
    freezeMatrixRevision: vi.fn().mockResolvedValue({}),
    listMatrixRevisions: vi.fn().mockResolvedValue([]),
    findMatrixRevision: vi.fn().mockResolvedValue({}),
    findMatrixRevisionArtifact: vi.fn().mockResolvedValue({
      artifact: {
        id: '0190f000-0000-7000-8000-000000000099',
        matrixRevisionId,
        format: 'CSV',
        contentSha256: 'a'.repeat(64),
        rendererVersion: 'forgeops.matrix-revision-artifact/v1',
        createdAt: '2026-08-04T12:00:00.000Z',
      },
      content: Buffer.from('requirement\n'),
    }),
    findNarrativeDocumentDraft: vi.fn().mockResolvedValue({}),
    createNarrativeDocumentDraft: vi.fn().mockResolvedValue({}),
    updateNarrativeDocumentDraft: vi.fn().mockResolvedValue({}),
    findNarrativeDocumentArtifact: vi.fn().mockResolvedValue({
      artifact: {
        id: '0190f000-0000-7000-8000-00000000009b',
        narrativeDocumentDraftId,
        version: 1,
        format: 'DOCX',
        contentSha256: 'a'.repeat(64),
        rendererVersion: 'forgeops.narrative-documents/v1',
        createdAt: '2026-08-07T12:00:00.000Z',
      },
      kind: 'IMPLEMENTATION_GUIDE',
      content: Buffer.from('synthetic narrative docx bytes'),
    }),
    assessmentHistory: vi.fn().mockResolvedValue([]),
    recordAssessment: vi.fn().mockResolvedValue({}),
    listTailoringSchemes: vi.fn().mockResolvedValue([]),
    createTailoringScheme: vi.fn().mockResolvedValue({}),
    activateTailoringScheme: vi.fn().mockResolvedValue({}),
    recordProjectScopeClaim: vi.fn().mockResolvedValue({}),
    listEvidenceArtifacts: vi.fn().mockResolvedValue([]),
    recordEvidence: vi.fn().mockResolvedValue({}),
    listGaps: vi.fn().mockResolvedValue([]),
    linkGapWorkItem: vi.fn().mockResolvedValue({}),
    closeGap: vi.fn().mockResolvedValue({}),
  } as unknown as TailoringService;
  const assistant = {
    assist: vi.fn().mockResolvedValue({}),
    findRun: vi.fn().mockResolvedValue({}),
    disposition: vi.fn().mockResolvedValue({}),
  };
  const extraction = {
    freezeCanonicalSource: vi.fn().mockResolvedValue({}),
    requestExtraction: vi.fn().mockResolvedValue({}),
    listExtractionRuns: vi.fn().mockResolvedValue({
      items: [],
      total: 0,
      limit: 50,
      offset: 0,
      hasMore: false,
    }),
    findExtractionRun: vi.fn().mockResolvedValue({}),
    refreshExtractionRun: vi.fn().mockResolvedValue({}),
    completeExtractionRun: vi.fn().mockResolvedValue({}),
    cancelExtractionRun: vi.fn().mockResolvedValue({}),
    getReview: vi.fn().mockResolvedValue({}),
    recordDisposition: vi.fn().mockResolvedValue({}),
    addHumanCandidate: vi.fn().mockResolvedValue({}),
    attestEmptyExtractionRun: vi.fn().mockResolvedValue({}),
    promoteExtractionRun: vi.fn().mockResolvedValue({}),
  };

  return {
    service,
    assistant,
    extraction,
    controller: new TailoringController(service, assistant, extraction as never),
  };
}

describe('tailoring controller', () => {
  it('passes authenticated scope and validated matrix/history paths to the service', async () => {
    const { service, controller } = makeController();

    await controller.requirementSets(principal, projectId);
    await controller.matrix(principal, projectId, requirementSetId);
    await controller.assessmentHistory(principal, projectId, sourceRequirementId);

    expect(service.requirementSets).toHaveBeenCalledWith(principal, projectId);
    expect(service.matrix).toHaveBeenCalledWith(principal, { projectId, requirementSetId });
    expect(service.assessmentHistory).toHaveBeenCalledWith(principal, {
      projectId,
      sourceRequirementId,
    });
  });

  it('routes extraction list, request, read, complete, cancel, review, disposition, attest-empty, and promote', async () => {
    const { extraction, controller } = makeController();
    const extractionRunId = '0190f000-0000-7000-8000-0000000000f1';
    const requirementCandidateId = '0190f000-0000-7000-8000-0000000000aa';
    const body = {
      documentRevisionId: '0190f000-0000-7000-8000-0000000000d6',
      canonicalSourceArtifactId: '0190f000-0000-7000-8000-0000000000e1',
      rulePack: { name: 'synthetic-rules', version: '1', digest: 'a'.repeat(64) },
    };
    const dispositionBody = { kind: 'ACCEPT' };
    const humanBody = { byteStart: 0, byteEnd: 10 };
    const attestBody = { rationale: 'synthetic empty corpus' };

    await controller.listExtractionRuns(principal, { limit: '25' });
    await controller.requestExtraction(principal, body);
    await controller.findExtractionRun(principal, extractionRunId);
    await controller.refreshExtractionRun(principal, extractionRunId);
    await controller.completeExtractionRun(principal, extractionRunId);
    await controller.cancelExtractionRun(principal, extractionRunId);
    await controller.getExtractionReview(principal, extractionRunId);
    await controller.recordCandidateDisposition(principal, requirementCandidateId, dispositionBody);
    await controller.addHumanCandidate(principal, extractionRunId, humanBody);
    await controller.attestEmptyExtractionRun(principal, extractionRunId, attestBody);
    await controller.promoteExtractionRun(principal, extractionRunId);

    expect(extraction.freezeCanonicalSource).not.toHaveBeenCalled();
    expect(extraction.listExtractionRuns).toHaveBeenCalledWith(principal, { limit: '25' });
    expect(extraction.requestExtraction).toHaveBeenCalledWith(principal, body);
    expect(extraction.findExtractionRun).toHaveBeenCalledWith(principal, { extractionRunId });
    expect(extraction.refreshExtractionRun).toHaveBeenCalledWith(principal, { extractionRunId });
    expect(extraction.completeExtractionRun).toHaveBeenCalledWith(principal, { extractionRunId });
    expect(extraction.cancelExtractionRun).toHaveBeenCalledWith(principal, { extractionRunId });
    expect(extraction.getReview).toHaveBeenCalledWith(principal, { extractionRunId });
    expect(extraction.recordDisposition).toHaveBeenCalledWith(
      principal,
      { requirementCandidateId },
      dispositionBody,
    );
    expect(extraction.addHumanCandidate).toHaveBeenCalledWith(
      principal,
      { extractionRunId },
      humanBody,
    );
    expect(extraction.attestEmptyExtractionRun).toHaveBeenCalledWith(
      principal,
      { extractionRunId },
      attestBody,
    );
    expect(extraction.promoteExtractionRun).toHaveBeenCalledWith(principal, { extractionRunId });
  });

  it('leaves refined assessment validation to the service and preserves the request', async () => {
    const { service, controller } = makeController();
    const body = {
      projectId,
      sourceRequirementId,
      applicability: 'NOT_APPLICABLE',
      code: null,
      rationale: null,
      supersedesAssessmentId: null,
    };

    await controller.recordAssessment(principal, body);

    // The service, rather than the generic controller parser, emits the
    // rationale-specific BAD_REQUEST acceptance criterion.
    expect(service.recordAssessment).toHaveBeenCalledWith(principal, body);
  });

  it('passes explicit selectors for a freeze and restricted revision exports', async () => {
    const { service, controller } = makeController();

    await controller.freezeMatrixRevision(principal, projectId, requirementSetId);
    await controller.listMatrixRevisions(principal, projectId, requirementSetId);
    await controller.findMatrixRevision(principal, matrixRevisionId);

    expect(service.freezeMatrixRevision).toHaveBeenCalledWith(principal, {
      projectId,
      requirementSetId,
    });
    expect(service.listMatrixRevisions).toHaveBeenCalledWith(principal, {
      projectId,
      requirementSetId,
    });
    expect(service.findMatrixRevision).toHaveBeenCalledWith(principal, { matrixRevisionId });
  });

  it('streams the exact selected stored artifact through the export-authorized service path', async () => {
    const { service, controller } = makeController();

    const response = await controller.downloadMatrixRevisionArtifact(
      principal,
      matrixRevisionId,
      'CSV',
    );

    expect(service.findMatrixRevisionArtifact).toHaveBeenCalledWith(principal, {
      matrixRevisionId,
      format: 'CSV',
    });
    expect(response.getHeaders()).toMatchObject({ type: 'text/csv; charset=utf-8' });
  });

  it('uses the native XLSX media type when the immutable artifact is a workbook', async () => {
    const { service, controller } = makeController();
    const lookup = service.findMatrixRevisionArtifact as unknown as {
      mockResolvedValue(value: unknown): void;
    };
    lookup.mockResolvedValue({
      artifact: {
        id: '0190f000-0000-7000-8000-000000000099',
        matrixRevisionId,
        format: 'XLSX',
        contentSha256: 'a'.repeat(64),
        rendererVersion: 'forgeops.matrix-revision-artifact/v1',
        createdAt: '2026-08-04T12:00:00.000Z',
      },
      content: Buffer.from('synthetic workbook bytes'),
    });

    const response = await controller.downloadMatrixRevisionArtifact(
      principal,
      matrixRevisionId,
      'XLSX',
    );

    expect(response.getHeaders()).toMatchObject({
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: expect.stringContaining('.xlsx'),
    });
  });

  it('uses the native DOCX media type when the immutable artifact is a closure report', async () => {
    const { service, controller } = makeController();
    const lookup = service.findMatrixRevisionArtifact as unknown as {
      mockResolvedValue(value: unknown): void;
    };
    lookup.mockResolvedValue({
      artifact: {
        id: '0190f000-0000-7000-8000-000000000099',
        matrixRevisionId,
        format: 'DOCX',
        contentSha256: 'a'.repeat(64),
        rendererVersion: 'forgeops.matrix-revision-artifact/v1',
        createdAt: '2026-08-04T12:00:00.000Z',
      },
      content: Buffer.from('synthetic closure report bytes'),
    });

    const response = await controller.downloadMatrixRevisionArtifact(
      principal,
      matrixRevisionId,
      'DOCX',
    );

    expect(service.findMatrixRevisionArtifact).toHaveBeenCalledWith(principal, {
      matrixRevisionId,
      format: 'DOCX',
    });
    expect(response.getHeaders()).toMatchObject({
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      disposition: expect.stringContaining('.docx'),
    });
  });

  it('passes narrative document commands and streams the stored editable DOCX without changing the revision', async () => {
    const { service, controller } = makeController();
    const update = {
      expectedVersion: 1,
      content: {
        kind: 'IMPLEMENTATION_GUIDE',
        title: 'Human-authored implementation guide over the frozen status',
        purpose: null,
        translationRules: null,
        requirementNarratives: [],
      },
    };

    await controller.findNarrativeDocumentDraft(
      principal,
      matrixRevisionId,
      'IMPLEMENTATION_GUIDE',
    );
    await controller.createNarrativeDocumentDraft(principal, matrixRevisionId, 'CLOSURE_ROADMAP');
    await controller.updateNarrativeDocumentDraft(principal, narrativeDocumentDraftId, update);
    const response = await controller.downloadNarrativeDocumentArtifact(
      principal,
      narrativeDocumentDraftId,
      '1',
    );

    expect(service.findNarrativeDocumentDraft).toHaveBeenCalledWith(principal, {
      matrixRevisionId,
      kind: 'IMPLEMENTATION_GUIDE',
    });
    expect(service.createNarrativeDocumentDraft).toHaveBeenCalledWith(principal, {
      matrixRevisionId,
      kind: 'CLOSURE_ROADMAP',
    });
    expect(service.updateNarrativeDocumentDraft).toHaveBeenCalledWith(
      principal,
      narrativeDocumentDraftId,
      update,
    );
    expect(service.findNarrativeDocumentArtifact).toHaveBeenCalledWith(principal, {
      narrativeDocumentDraftId,
      version: 1,
    });
    expect(response.getHeaders()).toMatchObject({
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      disposition: `attachment; filename="forgeops-implementation-guide-${narrativeDocumentDraftId}-v1.docx"`,
    });
  });

  it('rejects malformed narrative document identifiers and kinds before the service sees them', async () => {
    const { service, controller } = makeController();

    expect(() =>
      controller.findNarrativeDocumentDraft(principal, matrixRevisionId, 'STATUS_DECK'),
    ).toThrow(ForgeOpsError);
    expect(() =>
      controller.createNarrativeDocumentDraft(principal, 'not-a-uuid', 'IMPLEMENTATION_GUIDE'),
    ).toThrow(ForgeOpsError);
    expect(() =>
      controller.updateNarrativeDocumentDraft(principal, 'not-a-uuid', { expectedVersion: 1 }),
    ).toThrow(ForgeOpsError);
    await expect(
      controller.downloadNarrativeDocumentArtifact(
        principal,
        narrativeDocumentDraftId,
        'not-a-version',
      ),
    ).rejects.toThrow(ForgeOpsError);

    expect(service.findNarrativeDocumentDraft).not.toHaveBeenCalled();
    expect(service.createNarrativeDocumentDraft).not.toHaveBeenCalled();
    expect(service.updateNarrativeDocumentDraft).not.toHaveBeenCalled();
    expect(service.findNarrativeDocumentArtifact).not.toHaveBeenCalled();
  });

  it('passes assistant selectors and body to the dedicated service without client-provided source text', async () => {
    const { assistant, controller } = makeController();
    const request = {
      projectId,
      requirementSetId,
      sourceRequirementId,
      humanQuestion: 'Does this apply to our project?',
      additionalContext: null,
      retryOfAssistantRunId: null,
    };

    await controller.assist(principal, request);
    await controller.findAssistantRun(principal, sourceRequirementId);
    await controller.disposition(principal, sourceRequirementId, { action: 'REJECT' });

    expect(assistant.assist).toHaveBeenCalledWith(principal, request);
    expect(assistant.findRun).toHaveBeenCalledWith(principal, sourceRequirementId);
    expect(assistant.disposition).toHaveBeenCalledWith(principal, sourceRequirementId, {
      action: 'REJECT',
    });
  });

  it('passes validated tailoring-scheme administration commands to the service', async () => {
    const { service, controller } = makeController();
    const createRequest = {
      projectId,
      name: 'T3 operational code scheme',
      description: 'Codes that carry their own gap and evidence semantics.',
      codes: [
        {
          id: 'GAP_REMEDIATION',
          label: 'Gap requiring remediation',
          definition: 'A requirement with an unresolved project gap.',
          requiresRationale: true,
          requiresEvidence: true,
          countsAsGap: true,
          requiresExternalAcceptance: true,
          isTerminal: false,
        },
      ],
      activate: true,
    };

    await controller.listTailoringSchemes(principal, projectId);
    await controller.createTailoringScheme(principal, createRequest);
    await controller.activateTailoringScheme(principal, projectId, tailoringSchemeId);

    expect(service.listTailoringSchemes).toHaveBeenCalledWith(principal, projectId);
    expect(service.createTailoringScheme).toHaveBeenCalledWith(principal, createRequest);
    expect(service.activateTailoringScheme).toHaveBeenCalledWith(principal, {
      projectId,
      tailoringSchemeId,
    });
  });

  it('passes validated scope and artifact-bound evidence commands to the service', async () => {
    const { service, controller } = makeController();
    const scopeClaim = {
      projectId,
      sourceRequirementId,
      statement: 'The project operates only in a controlled laboratory environment.',
      sourceLabel: 'Project charter',
    };
    const evidence = {
      artifactDocumentRevisionId,
      summary: 'Verification report confirms the required control is implemented.',
      sourceLabel: 'VR-17 section 4',
    };

    await controller.recordProjectScopeClaim(principal, scopeClaim);
    await controller.listEvidenceArtifacts(principal);
    await controller.recordEvidence(principal, tailoringAssessmentId, evidence);

    expect(service.recordProjectScopeClaim).toHaveBeenCalledWith(principal, scopeClaim);
    expect(service.listEvidenceArtifacts).toHaveBeenCalledWith(principal);
    expect(service.recordEvidence).toHaveBeenCalledWith(principal, tailoringAssessmentId, evidence);
  });

  it('passes validated gap reads, typed closure-action links, and closure commands to the service', async () => {
    const { service, controller } = makeController();
    const closureAction = {
      projectId,
      workItemId,
      linkType: 'CLOSURE_ACTION',
    };
    const closeRequest = {
      closureRationale: 'The linked verification action is complete and independently reviewed.',
      externalAcceptanceReference: 'Customer acceptance CA-42',
      externalAcceptedAt: '2030-01-02T03:04:05.000Z',
    };

    await controller.listGaps(principal, projectId);
    await controller.linkGapWorkItem(principal, gapId, closureAction);
    await controller.closeGap(principal, gapId, closeRequest);

    expect(service.listGaps).toHaveBeenCalledWith(principal, projectId);
    expect(service.linkGapWorkItem).toHaveBeenCalledWith(principal, gapId, closureAction);
    expect(service.closeGap).toHaveBeenCalledWith(principal, gapId, closeRequest);
  });

  it('rejects malformed route identifiers before the service sees a query', async () => {
    const { service, controller } = makeController();

    expect(() => controller.matrix(principal, 'not-a-uuid', requirementSetId)).toThrow(
      ForgeOpsError,
    );
    expect(() => controller.assessmentHistory(principal, projectId, 'not-a-uuid')).toThrow(
      ForgeOpsError,
    );
    expect(() => controller.requirementSets(principal, 'not-a-uuid')).toThrow(ForgeOpsError);
    expect(() => controller.findAssistantRun(principal, 'not-a-uuid')).toThrow(ForgeOpsError);
    expect(() =>
      controller.freezeMatrixRevision(principal, 'not-a-uuid', requirementSetId),
    ).toThrow(ForgeOpsError);
    expect(() => controller.listMatrixRevisions(principal, projectId, 'not-a-uuid')).toThrow(
      ForgeOpsError,
    );
    expect(() => controller.findMatrixRevision(principal, 'not-a-uuid')).toThrow(ForgeOpsError);
    await expect(
      controller.downloadMatrixRevisionArtifact(principal, matrixRevisionId, 'not-a-format'),
    ).rejects.toThrow(ForgeOpsError);
    expect(service.requirementSets).not.toHaveBeenCalled();
    expect(service.matrix).not.toHaveBeenCalled();
    expect(service.assessmentHistory).not.toHaveBeenCalled();
    expect(service.freezeMatrixRevision).not.toHaveBeenCalled();
    expect(service.listMatrixRevisions).not.toHaveBeenCalled();
    expect(service.findMatrixRevision).not.toHaveBeenCalled();
    expect(service.findMatrixRevisionArtifact).not.toHaveBeenCalled();
  });

  it('rejects malformed T3 route identifiers and commands before the service sees them', () => {
    const { service, controller } = makeController();

    expect(() => controller.listTailoringSchemes(principal, 'not-a-uuid')).toThrow(ForgeOpsError);
    expect(() => controller.activateTailoringScheme(principal, projectId, 'not-a-uuid')).toThrow(
      ForgeOpsError,
    );
    expect(() =>
      controller.createTailoringScheme(principal, {
        projectId,
        name: 'Invalid gap code',
        description: null,
        codes: [
          {
            id: 'GAP_WITHOUT_RATIONALE',
            label: 'Invalid',
            definition: 'A gap code must require a rationale.',
            requiresRationale: false,
            requiresEvidence: false,
            countsAsGap: true,
            requiresExternalAcceptance: false,
            isTerminal: false,
          },
        ],
        activate: true,
      }),
    ).toThrow(ForgeOpsError);
    expect(() =>
      controller.recordProjectScopeClaim(principal, {
        projectId,
        sourceRequirementId: 'not-a-uuid',
        statement: 'Invalid requirement reference.',
        sourceLabel: null,
      }),
    ).toThrow(ForgeOpsError);
    expect(() => controller.recordEvidence(principal, 'not-a-uuid', {})).toThrow(ForgeOpsError);
    expect(() => controller.listGaps(principal, 'not-a-uuid')).toThrow(ForgeOpsError);
    expect(() =>
      controller.linkGapWorkItem(principal, 'not-a-uuid', {
        projectId,
        workItemId,
        linkType: 'CLOSURE_ACTION',
      }),
    ).toThrow(ForgeOpsError);
    expect(() =>
      controller.closeGap(principal, gapId, {
        closureRationale: '',
        externalAcceptanceReference: null,
        externalAcceptedAt: null,
      }),
    ).toThrow(ForgeOpsError);

    expect(service.listTailoringSchemes).not.toHaveBeenCalled();
    expect(service.createTailoringScheme).not.toHaveBeenCalled();
    expect(service.activateTailoringScheme).not.toHaveBeenCalled();
    expect(service.recordProjectScopeClaim).not.toHaveBeenCalled();
    expect(service.recordEvidence).not.toHaveBeenCalled();
    expect(service.listGaps).not.toHaveBeenCalled();
    expect(service.linkGapWorkItem).not.toHaveBeenCalled();
    expect(service.closeGap).not.toHaveBeenCalled();
  });

  it('declares an action on every routed method', () => {
    expect(
      Reflect.getMetadata(REQUIRED_ACTION_METADATA, TailoringController.prototype.requirementSets),
    ).toBe('tailoring.requirements.read');
    expect(
      Reflect.getMetadata(REQUIRED_ACTION_METADATA, TailoringController.prototype.matrix),
    ).toBe('tailoring.requirements.read');
    expect(
      Reflect.getMetadata(
        REQUIRED_ACTION_METADATA,
        TailoringController.prototype.freezeMatrixRevision,
      ),
    ).toBe('tailoring.matrix_revisions.freeze');
    expect(
      Reflect.getMetadata(
        REQUIRED_ACTION_METADATA,
        TailoringController.prototype.listMatrixRevisions,
      ),
    ).toBe('tailoring.matrix_revisions.export');
    expect(
      Reflect.getMetadata(
        REQUIRED_ACTION_METADATA,
        TailoringController.prototype.findMatrixRevision,
      ),
    ).toBe('tailoring.matrix_revisions.export');
    expect(
      Reflect.getMetadata(
        REQUIRED_ACTION_METADATA,
        TailoringController.prototype.downloadMatrixRevisionArtifact,
      ),
    ).toBe('tailoring.matrix_revisions.export');
    expect(
      Reflect.getMetadata(
        REQUIRED_ACTION_METADATA,
        TailoringController.prototype.findNarrativeDocumentDraft,
      ),
    ).toBe('tailoring.narrative_documents.read');
    expect(
      Reflect.getMetadata(
        REQUIRED_ACTION_METADATA,
        TailoringController.prototype.createNarrativeDocumentDraft,
      ),
    ).toBe('tailoring.narrative_documents.manage');
    expect(
      Reflect.getMetadata(
        REQUIRED_ACTION_METADATA,
        TailoringController.prototype.updateNarrativeDocumentDraft,
      ),
    ).toBe('tailoring.narrative_documents.manage');
    expect(
      Reflect.getMetadata(
        REQUIRED_ACTION_METADATA,
        TailoringController.prototype.downloadNarrativeDocumentArtifact,
      ),
    ).toBe('tailoring.narrative_documents.read');
    expect(
      Reflect.getMetadata(
        REQUIRED_ACTION_METADATA,
        TailoringController.prototype.requestExtraction,
      ),
    ).toBe('tailoring.extraction.request');
    expect(
      Reflect.getMetadata(
        REQUIRED_ACTION_METADATA,
        TailoringController.prototype.findExtractionRun,
      ),
    ).toBe('tailoring.extraction.read');
    expect(
      Reflect.getMetadata(
        REQUIRED_ACTION_METADATA,
        TailoringController.prototype.refreshExtractionRun,
      ),
    ).toBe('tailoring.extraction.request');
    expect(
      Reflect.getMetadata(
        REQUIRED_ACTION_METADATA,
        TailoringController.prototype.completeExtractionRun,
      ),
    ).toBe('tailoring.extraction.request');
    expect(
      Reflect.getMetadata(
        REQUIRED_ACTION_METADATA,
        TailoringController.prototype.cancelExtractionRun,
      ),
    ).toBe('tailoring.extraction.request');
    expect(
      Reflect.getMetadata(
        REQUIRED_ACTION_METADATA,
        TailoringController.prototype.getExtractionReview,
      ),
    ).toBe('tailoring.extraction.read');
    expect(
      Reflect.getMetadata(
        REQUIRED_ACTION_METADATA,
        TailoringController.prototype.recordCandidateDisposition,
      ),
    ).toBe('tailoring.extraction.disposition');
    expect(
      Reflect.getMetadata(
        REQUIRED_ACTION_METADATA,
        TailoringController.prototype.addHumanCandidate,
      ),
    ).toBe('tailoring.extraction.disposition');
    expect(
      Reflect.getMetadata(
        REQUIRED_ACTION_METADATA,
        TailoringController.prototype.attestEmptyExtractionRun,
      ),
    ).toBe('tailoring.extraction.attest_empty');
    expect(
      Reflect.getMetadata(
        REQUIRED_ACTION_METADATA,
        TailoringController.prototype.promoteExtractionRun,
      ),
    ).toBe('tailoring.extraction.promote');
    expect(
      Reflect.getMetadata(
        REQUIRED_ACTION_METADATA,
        TailoringController.prototype.assessmentHistory,
      ),
    ).toBe('tailoring.requirements.read');
    expect(
      Reflect.getMetadata(REQUIRED_ACTION_METADATA, TailoringController.prototype.recordAssessment),
    ).toBe('tailoring.assessments.record');
    expect(
      Reflect.getMetadata(
        REQUIRED_ACTION_METADATA,
        TailoringController.prototype.listTailoringSchemes,
      ),
    ).toBe('tailoring.requirements.read');
    expect(
      Reflect.getMetadata(
        REQUIRED_ACTION_METADATA,
        TailoringController.prototype.createTailoringScheme,
      ),
    ).toBe('tailoring.schemes.manage');
    expect(
      Reflect.getMetadata(
        REQUIRED_ACTION_METADATA,
        TailoringController.prototype.activateTailoringScheme,
      ),
    ).toBe('tailoring.schemes.manage');
    expect(
      Reflect.getMetadata(
        REQUIRED_ACTION_METADATA,
        TailoringController.prototype.recordProjectScopeClaim,
      ),
    ).toBe('tailoring.scope_claims.record');
    expect(
      Reflect.getMetadata(
        REQUIRED_ACTION_METADATA,
        TailoringController.prototype.listEvidenceArtifacts,
      ),
    ).toBe('tailoring.requirements.read');
    expect(
      Reflect.getMetadata(REQUIRED_ACTION_METADATA, TailoringController.prototype.recordEvidence),
    ).toBe('tailoring.evidence.record');
    expect(
      Reflect.getMetadata(REQUIRED_ACTION_METADATA, TailoringController.prototype.listGaps),
    ).toBe('tailoring.requirements.read');
    expect(
      Reflect.getMetadata(REQUIRED_ACTION_METADATA, TailoringController.prototype.linkGapWorkItem),
    ).toBe('tailoring.gaps.link_closure_action');
    expect(
      Reflect.getMetadata(REQUIRED_ACTION_METADATA, TailoringController.prototype.closeGap),
    ).toBe('tailoring.gaps.close');
    expect(
      Reflect.getMetadata(REQUIRED_ACTION_METADATA, TailoringController.prototype.assist),
    ).toBe('tailoring.assistant.request');
    expect(
      Reflect.getMetadata(REQUIRED_ACTION_METADATA, TailoringController.prototype.findAssistantRun),
    ).toBe('tailoring.requirements.read');
    expect(
      Reflect.getMetadata(REQUIRED_ACTION_METADATA, TailoringController.prototype.disposition),
    ).toBe('tailoring.assistant.disposition');
  });
});
