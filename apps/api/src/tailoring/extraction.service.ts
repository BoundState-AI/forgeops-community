// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import {
  AddHumanCandidateRequestSchema,
  AttestEmptyExtractionRunRequestSchema,
  EXTRACTION_CONTRACT_VERSION,
  EXTRACTION_JOB_TYPE,
  ExtractionRunPathSchema,
  ExtractionRunListQuerySchema,
  FreezeCanonicalSourceArtifactRequestSchema,
  RecordCandidateDispositionRequestSchema,
  RequirementCandidatePathSchema,
  RequestExtractionRunSchema,
  type AuthenticatedPrincipal,
  type CanonicalSourceArtifact,
  type ExtractionEmptyAttestation,
  type ExtractionPromotionResult,
  type ExtractionReview,
  type ExtractionRun,
  type ExtractionRunPage,
  type ExtractionRunWithCandidates,
  type RequirementCandidate,
  type RequirementCandidateDisposition,
} from '@forgeops/shared';

import { ForgeOpsError } from '../common/http/forgeops-error';
import {
  AiProviderCallError,
  sanitizeExtractionProviderFailureCode,
} from '../ai/ai-provider.contract';
import { AiProviderGateway } from '../ai/ai-provider.gateway';
import { PolicyService } from '../policy/policy.service';
import {
  latestDispositionByCandidate,
  prepareHumanCandidateClaim,
  rederiveCorrectedSpan,
} from './candidate-review';
import { fingerprintExtractionJob } from './canonical-source';
import { CanonicalSourceArtifactStore } from './canonical-source.store';
import { ExtractionStore } from './extraction.store';

/**
 * FORGE-owned extraction orchestration ([D-0047]).
 *
 * Authorization, tenancy, span verification, and durable records stay here.
 * The provider is called outside any database transaction and never receives
 * database credentials or SourceRequirement write capability.
 */
@Injectable()
export class ExtractionService {
  constructor(
    @Inject(CanonicalSourceArtifactStore)
    private readonly artifacts: CanonicalSourceArtifactStore,
    @Inject(ExtractionStore)
    private readonly store: ExtractionStore,
    @Inject(AiProviderGateway)
    private readonly ai: AiProviderGateway,
    @Inject(PolicyService)
    private readonly policy: PolicyService,
  ) {}

  async freezeCanonicalSource(
    principal: AuthenticatedPrincipal,
    request: unknown,
  ): Promise<CanonicalSourceArtifact> {
    this.authorize(principal, 'tailoring.canonical_source.freeze');
    const parsed = FreezeCanonicalSourceArtifactRequestSchema.safeParse(request);
    if (!parsed.success) {
      throw new ForgeOpsError(
        'BAD_REQUEST',
        'The canonical source freeze request is not well formed.',
      );
    }

    const result = await this.artifacts.freeze({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      request: parsed.data,
    });
    if (result.kind === 'NOT_FOUND') {
      throw new ForgeOpsError('NOT_FOUND', 'The source document revision is unavailable.');
    }
    if (result.kind === 'SOURCE_MISMATCH') {
      throw new ForgeOpsError(
        'BAD_REQUEST',
        'The source file digest does not match the selected document revision.',
      );
    }
    return result.artifact;
  }

  async requestExtraction(
    principal: AuthenticatedPrincipal,
    request: unknown,
  ): Promise<ExtractionRunWithCandidates> {
    this.authorize(principal, 'tailoring.extraction.request');
    const parsed = RequestExtractionRunSchema.safeParse(request);
    if (!parsed.success) {
      throw new ForgeOpsError('BAD_REQUEST', 'The extraction request is not well formed.');
    }

    const artifactBundle = await this.artifacts.findContent(
      principal.organizationId,
      parsed.data.canonicalSourceArtifactId,
      { actorPersonId: principal.personId, actorSessionId: principal.sessionId },
    );
    if (artifactBundle === null) {
      throw new ForgeOpsError('NOT_FOUND', 'The canonical source artifact is unavailable.');
    }
    if (artifactBundle.artifact.documentRevisionId !== parsed.data.documentRevisionId) {
      throw new ForgeOpsError(
        'BAD_REQUEST',
        'The canonical source artifact does not belong to the stated document revision.',
      );
    }

    const analysisOptions = {
      ...parsed.data.analysisOptions,
      ...(parsed.data.deliberateRerunKey === null
        ? {}
        : { deliberateRerunKey: parsed.data.deliberateRerunKey }),
    };

    const jobFingerprint = fingerprintExtractionJob({
      contractVersion: EXTRACTION_CONTRACT_VERSION,
      organizationId: principal.organizationId,
      jobType: EXTRACTION_JOB_TYPE,
      documentRevisionId: parsed.data.documentRevisionId,
      originalSourceFileSha256: artifactBundle.artifact.originalSourceFileSha256,
      canonicalContentSha256: artifactBundle.artifact.contentSha256,
      rulePack: parsed.data.rulePack,
      analysisOptions,
    });

    const created = await this.store.createRun({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      documentRevisionId: parsed.data.documentRevisionId,
      canonicalSourceArtifactId: artifactBundle.artifact.id,
      originalSourceFileSha256: artifactBundle.artifact.originalSourceFileSha256,
      canonicalContentSha256: artifactBundle.artifact.contentSha256,
      jobFingerprint,
      contractVersion: EXTRACTION_CONTRACT_VERSION,
      jobType: EXTRACTION_JOB_TYPE,
      rulePack: parsed.data.rulePack,
      analysisOptions,
      providerKind: this.ai.extractionProviderKind(),
    });

    // Same semantic fingerprint → original durable run without re-driving lifecycle.
    if (created.kind === 'EXISTING') {
      if (isTerminal(created.run.state)) {
        return { ...created.run, candidates: created.candidates };
      }
      // Crash recovery / incomplete submit: ensure provider job + externalJobId.
      return this.ensureSubmitted(principal, created.run, artifactBundle.content);
    }

    return this.ensureSubmitted(principal, created.run, artifactBundle.content);
  }

  async listExtractionRuns(
    principal: AuthenticatedPrincipal,
    request: unknown,
  ): Promise<ExtractionRunPage> {
    this.authorize(principal, 'tailoring.extraction.read');
    const parsed = ExtractionRunListQuerySchema.safeParse(request);
    if (!parsed.success) {
      throw new ForgeOpsError('BAD_REQUEST', 'The extraction-run list query is not well formed.');
    }

    return this.store.listRuns(principal.organizationId, parsed.data);
  }

  async findExtractionRun(
    principal: AuthenticatedPrincipal,
    request: unknown,
  ): Promise<ExtractionRunWithCandidates> {
    this.authorize(principal, 'tailoring.extraction.read');
    const parsed = ExtractionRunPathSchema.safeParse(request);
    if (!parsed.success) {
      throw new ForgeOpsError('BAD_REQUEST', 'The extraction run selector is not well formed.');
    }
    const found = await this.store.findRun(principal.organizationId, parsed.data.extractionRunId);
    if (found === null) {
      throw new ForgeOpsError('NOT_FOUND', 'The extraction run is unavailable.');
    }
    return { ...found.run, candidates: found.candidates };
  }

  async cancelExtractionRun(
    principal: AuthenticatedPrincipal,
    request: unknown,
  ): Promise<ExtractionRunWithCandidates> {
    this.authorize(principal, 'tailoring.extraction.request');
    const parsed = ExtractionRunPathSchema.safeParse(request);
    if (!parsed.success) {
      throw new ForgeOpsError('BAD_REQUEST', 'The extraction run selector is not well formed.');
    }

    const found = await this.store.findRun(principal.organizationId, parsed.data.extractionRunId);
    if (found === null) {
      throw new ForgeOpsError('NOT_FOUND', 'The extraction run is unavailable.');
    }

    if (found.run.externalJobId !== null && !isTerminal(found.run.state)) {
      try {
        await this.ai.cancelExtraction(
          {
            principal,
            action: 'tailoring.extraction.request',
            inputReference: {
              extractionRunId: found.run.id,
              documentRevisionId: found.run.documentRevisionId,
            },
            retrievalScope: {
              kind: 'DOCUMENT_REVISION',
              documentRevisionId: found.run.documentRevisionId,
            },
          },
          {
            organizationId: principal.organizationId,
            externalJobId: found.run.externalJobId,
          },
          found.run.contractVersion,
        );
      } catch (error) {
        if (!(error instanceof AiProviderCallError)) {
          throw error;
        }
        // Local cancel still records terminal CANCELLED; provider unavailability
        // must not leave the manual workbench blocked.
      }
    }

    const cancelled = await this.store.cancelRun(
      principal.organizationId,
      parsed.data.extractionRunId,
      principal.personId,
      principal.sessionId,
    );
    if (cancelled === null) {
      throw new ForgeOpsError('NOT_FOUND', 'The extraction run is unavailable.');
    }
    const candidates = await this.store.listCandidates(principal.organizationId, cancelled.id);
    return { ...cancelled, candidates };
  }

  async getReview(principal: AuthenticatedPrincipal, request: unknown): Promise<ExtractionReview> {
    this.authorize(principal, 'tailoring.extraction.read');
    const parsed = ExtractionRunPathSchema.safeParse(request);
    if (!parsed.success) {
      throw new ForgeOpsError('BAD_REQUEST', 'The extraction run selector is not well formed.');
    }

    const found = await this.store.findRun(principal.organizationId, parsed.data.extractionRunId);
    if (found === null) {
      throw new ForgeOpsError('NOT_FOUND', 'The extraction run is unavailable.');
    }

    const dispositions = await this.store.listDispositions(
      principal.organizationId,
      parsed.data.extractionRunId,
    );
    const latest = latestDispositionByCandidate(dispositions);
    const unresolvedCandidateIds = found.candidates
      .filter((candidate) => !latest.has(candidate.id))
      .map((candidate) => candidate.id);
    const promotion = await this.store.findPromotion(
      principal.organizationId,
      parsed.data.extractionRunId,
    );
    const emptyAttestation = await this.store.findEmptyAttestation(
      principal.organizationId,
      parsed.data.extractionRunId,
    );

    return {
      run: found.run,
      items: found.candidates.map((candidate) => ({
        candidate,
        latestDisposition: latest.get(candidate.id) ?? null,
        resolved: latest.has(candidate.id),
      })),
      unresolvedCandidateIds,
      promotion,
      emptyAttestation,
    };
  }

  async recordDisposition(
    principal: AuthenticatedPrincipal,
    path: unknown,
    body: unknown,
  ): Promise<RequirementCandidateDisposition> {
    this.authorize(principal, 'tailoring.extraction.disposition');
    const pathParsed = RequirementCandidatePathSchema.safeParse(path);
    const bodyParsed = RecordCandidateDispositionRequestSchema.safeParse(body);
    if (!pathParsed.success || !bodyParsed.success) {
      throw new ForgeOpsError('BAD_REQUEST', 'The disposition request is not well formed.');
    }

    const request = bodyParsed.data;
    // REJECT without reason is refused by RecordCandidateDispositionRequestSchema.

    const hasSpan = request.selectedByteStart !== null && request.selectedByteEnd !== null;
    if (request.kind === 'EDIT' && !hasSpan) {
      const hasMetadata =
        request.sourceTag !== null ||
        request.sourceModality !== null ||
        request.parentSourceTag !== null ||
        request.locator !== null;
      if (!hasMetadata) {
        throw new ForgeOpsError(
          'BAD_REQUEST',
          'Metadata edit requires at least one metadata field or a corrected span.',
        );
      }
    }

    let rederivedVerbatimText: string | null = null;
    if (hasSpan) {
      const candidateBundle = await this.store.findRunByCandidate(
        principal.organizationId,
        pathParsed.data.requirementCandidateId,
      );
      if (candidateBundle === null) {
        throw new ForgeOpsError('NOT_FOUND', 'The requirement candidate is unavailable.');
      }
      const artifact = await this.artifacts.findContent(
        principal.organizationId,
        candidateBundle.run.canonicalSourceArtifactId,
      );
      if (artifact === null) {
        throw new ForgeOpsError('NOT_FOUND', 'The canonical source artifact is unavailable.');
      }
      const rederived = rederiveCorrectedSpan({
        canonicalBytes: artifact.content,
        selectedByteStart: request.selectedByteStart as number,
        selectedByteEnd: request.selectedByteEnd as number,
      });
      if (rederived.kind === 'SOURCE_TEXT_MISMATCH') {
        throw new ForgeOpsError('BAD_REQUEST', rederived.detail, {
          failureCode: 'SOURCE_TEXT_MISMATCH',
        });
      }
      rederivedVerbatimText = rederived.rederivedVerbatimText;
    }

    const result = await this.store.recordDisposition({
      organizationId: principal.organizationId,
      requirementCandidateId: pathParsed.data.requirementCandidateId,
      kind: request.kind,
      selectedByteStart: request.selectedByteStart,
      selectedByteEnd: request.selectedByteEnd,
      sourceTag: request.sourceTag,
      sourceModality: request.sourceModality,
      parentSourceTag: request.parentSourceTag,
      locator: request.locator,
      reason: request.reason,
      rederivedVerbatimText,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
    });

    if (result.kind === 'NOT_FOUND') {
      throw new ForgeOpsError('NOT_FOUND', 'The requirement candidate is unavailable.');
    }
    if (result.kind === 'RUN_NOT_REVIEWABLE') {
      throw new ForgeOpsError(
        'CONFLICT',
        `Dispositions require a SUCCEEDED extraction run; current state is ${result.runState}.`,
      );
    }
    if (result.kind === 'ATTESTED_TERMINAL') {
      throw new ForgeOpsError(
        'CONFLICT',
        'Empty-corpus attestation is terminal; further dispositions require a new extraction run.',
      );
    }
    if (result.kind === 'REJECT_REASON_REQUIRED') {
      throw new ForgeOpsError('BAD_REQUEST', 'Rejection requires a non-blank reason.');
    }
    return result.disposition;
  }

  async addHumanCandidate(
    principal: AuthenticatedPrincipal,
    path: unknown,
    body: unknown,
  ): Promise<RequirementCandidate> {
    this.authorize(principal, 'tailoring.extraction.disposition');
    const pathParsed = ExtractionRunPathSchema.safeParse(path);
    const bodyParsed = AddHumanCandidateRequestSchema.safeParse(body);
    if (!pathParsed.success || !bodyParsed.success) {
      throw new ForgeOpsError('BAD_REQUEST', 'The human candidate request is not well formed.');
    }

    const found = await this.store.findRun(
      principal.organizationId,
      pathParsed.data.extractionRunId,
    );
    if (found === null) {
      throw new ForgeOpsError('NOT_FOUND', 'The extraction run is unavailable.');
    }
    if (found.run.state !== 'SUCCEEDED') {
      throw new ForgeOpsError(
        'CONFLICT',
        `Human-entered candidates require a SUCCEEDED run; current state is ${found.run.state}.`,
      );
    }

    const artifact = await this.artifacts.findContent(
      principal.organizationId,
      found.run.canonicalSourceArtifactId,
    );
    if (artifact === null) {
      throw new ForgeOpsError('NOT_FOUND', 'The canonical source artifact is unavailable.');
    }

    const prepared = prepareHumanCandidateClaim({
      claimedSourceTag: bodyParsed.data.claimedSourceTag,
      byteStart: bodyParsed.data.byteStart,
      byteEnd: bodyParsed.data.byteEnd,
      sourceModality: bodyParsed.data.sourceModality,
      parentSourceTag: bodyParsed.data.parentSourceTag,
      locator: bodyParsed.data.locator,
      canonicalBytes: artifact.content,
    });
    if (prepared.kind === 'SOURCE_TEXT_MISMATCH') {
      throw new ForgeOpsError('BAD_REQUEST', prepared.detail, {
        failureCode: 'SOURCE_TEXT_MISMATCH',
      });
    }

    const result = await this.store.addHumanCandidate({
      organizationId: principal.organizationId,
      extractionRunId: pathParsed.data.extractionRunId,
      proposal: prepared.proposal,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
    });

    if (result.kind === 'NOT_FOUND') {
      throw new ForgeOpsError('NOT_FOUND', 'The extraction run is unavailable.');
    }
    if (result.kind === 'RUN_NOT_REVIEWABLE') {
      throw new ForgeOpsError(
        'CONFLICT',
        `Human-entered candidates require a SUCCEEDED run; current state is ${result.runState}.`,
      );
    }
    if (result.kind === 'ATTESTED_TERMINAL') {
      throw new ForgeOpsError(
        'CONFLICT',
        'Empty-corpus attestation is terminal; further human-entered candidates require a new extraction run.',
      );
    }
    return result.candidate;
  }

  async attestEmptyExtractionRun(
    principal: AuthenticatedPrincipal,
    path: unknown,
    body: unknown,
  ): Promise<ExtractionEmptyAttestation> {
    this.authorize(principal, 'tailoring.extraction.attest_empty');
    const pathParsed = ExtractionRunPathSchema.safeParse(path);
    const bodyParsed = AttestEmptyExtractionRunRequestSchema.safeParse(body);
    if (!pathParsed.success || !bodyParsed.success) {
      throw new ForgeOpsError(
        'BAD_REQUEST',
        'The empty-corpus attestation request is not well formed.',
      );
    }

    const result = await this.store.attestEmptyRun({
      organizationId: principal.organizationId,
      extractionRunId: pathParsed.data.extractionRunId,
      rationale: bodyParsed.data.rationale,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
    });

    if (result.kind === 'NOT_FOUND') {
      throw new ForgeOpsError('NOT_FOUND', 'The extraction run is unavailable.');
    }
    if (result.kind === 'RUN_NOT_ATTESTABLE') {
      throw new ForgeOpsError(
        'CONFLICT',
        `Empty-corpus attestation requires a SUCCEEDED extraction run; current state is ${result.runState}.`,
      );
    }
    if (result.kind === 'NOT_EMPTY_CORPUS') {
      throw new ForgeOpsError(
        'CONFLICT',
        'Empty-corpus attestation requires zero candidates or every latest disposition to be REJECT.',
      );
    }
    if (result.kind === 'ALREADY_ATTESTED') {
      return result.attestation;
    }
    return result.attestation;
  }

  async promoteExtractionRun(
    principal: AuthenticatedPrincipal,
    request: unknown,
  ): Promise<ExtractionPromotionResult> {
    this.authorize(principal, 'tailoring.extraction.promote');
    const parsed = ExtractionRunPathSchema.safeParse(request);
    if (!parsed.success) {
      throw new ForgeOpsError('BAD_REQUEST', 'The extraction run selector is not well formed.');
    }

    const result = await this.store.promoteRun({
      organizationId: principal.organizationId,
      extractionRunId: parsed.data.extractionRunId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
    });

    if (result.kind === 'NOT_FOUND') {
      throw new ForgeOpsError('NOT_FOUND', 'The extraction run is unavailable.');
    }
    if (result.kind === 'RUN_NOT_READY') {
      throw new ForgeOpsError(
        'CONFLICT',
        `Promotion requires a SUCCEEDED extraction run; current state is ${result.runState}.`,
      );
    }
    if (result.kind === 'UNRESOLVED') {
      throw new ForgeOpsError(
        'CONFLICT',
        'Promotion is blocked while any candidate is unresolved.',
        { unresolvedCandidateIds: result.unresolvedCandidateIds },
      );
    }
    if (result.kind === 'EMPTY_ATTESTATION_REQUIRED') {
      throw new ForgeOpsError(
        'CONFLICT',
        'Empty or all-rejected promotion requires a terminal empty-corpus attestation.',
      );
    }
    if (result.kind === 'IMPORT_REFUSED') {
      throw new ForgeOpsError(
        'BAD_REQUEST',
        'Promotion refused: projected import rows are not acceptable.',
        { problems: result.problems },
      );
    }

    return {
      run: result.run,
      promotion: result.promotion,
      requirementSetId: result.requirementSetId,
      importedCount: result.importedCount,
      alreadyPromoted: result.alreadyPromoted,
    };
  }

  /**
   * Canonical durable polling hop. Performs **one** provider status lookup.
   * Does not loop until completion. `completeExtractionRun` is a deprecated alias.
   */
  async refreshExtractionRun(
    principal: AuthenticatedPrincipal,
    request: unknown,
  ): Promise<ExtractionRunWithCandidates> {
    this.authorize(principal, 'tailoring.extraction.request');
    const parsed = ExtractionRunPathSchema.safeParse(request);
    if (!parsed.success) {
      throw new ForgeOpsError('BAD_REQUEST', 'The extraction run selector is not well formed.');
    }

    const found = await this.store.findRun(principal.organizationId, parsed.data.extractionRunId);
    if (found === null) {
      throw new ForgeOpsError('NOT_FOUND', 'The extraction run is unavailable.');
    }
    if (isTerminal(found.run.state)) {
      return { ...found.run, candidates: found.candidates };
    }

    const artifactBundle = await this.artifacts.findContent(
      principal.organizationId,
      found.run.canonicalSourceArtifactId,
    );
    if (artifactBundle === null) {
      throw new ForgeOpsError('NOT_FOUND', 'The canonical source artifact is unavailable.');
    }

    let run = found.run;
    if (run.externalJobId === null) {
      const submitted = await this.ensureSubmitted(principal, run, artifactBundle.content);
      if (isTerminal(submitted.state) || submitted.externalJobId === null) {
        return submitted;
      }
      run = submitted;
    }

    const externalJobId = run.externalJobId as string;
    try {
      const status = await this.ai.getExtractionStatus(
        {
          principal,
          action: 'tailoring.extraction.request',
          inputReference: {
            extractionRunId: run.id,
            documentRevisionId: run.documentRevisionId,
          },
          retrievalScope: {
            kind: 'DOCUMENT_REVISION',
            documentRevisionId: run.documentRevisionId,
          },
        },
        { organizationId: principal.organizationId, externalJobId },
        run.contractVersion,
      );
      assertProviderEcho(principal.organizationId, externalJobId, status);

      if (status.state === 'QUEUED' || status.state === 'RUNNING') {
        const candidates = await this.store.listCandidates(principal.organizationId, run.id);
        return { ...run, candidates };
      }

      if (status.state === 'FAILED') {
        const failed = await this.store.failRun({
          organizationId: principal.organizationId,
          extractionRunId: run.id,
          failureCode: sanitizeExtractionProviderFailureCode(status.failureCode),
          externalJobId,
          actorPersonId: principal.personId,
          actorSessionId: principal.sessionId,
        });
        if (failed === null) {
          throw new ForgeOpsError('NOT_FOUND', 'The extraction run is unavailable.');
        }
        return { ...failed, candidates: [] };
      }

      if (status.state === 'CANCELLED') {
        const cancelled = await this.store.cancelRun(
          principal.organizationId,
          run.id,
          principal.personId,
          principal.sessionId,
        );
        if (cancelled === null) {
          throw new ForgeOpsError('NOT_FOUND', 'The extraction run is unavailable.');
        }
        return { ...cancelled, candidates: [] };
      }

      // SUCCEEDED — fetch once and admit candidates (no TX across provider).
      const result = await this.ai.fetchExtractionResult(
        {
          principal,
          action: 'tailoring.extraction.request',
          inputReference: {
            extractionRunId: run.id,
            documentRevisionId: run.documentRevisionId,
          },
          retrievalScope: {
            kind: 'DOCUMENT_REVISION',
            documentRevisionId: run.documentRevisionId,
          },
        },
        { organizationId: principal.organizationId, externalJobId },
        run.contractVersion,
      );
      assertProviderEcho(principal.organizationId, externalJobId, result);
      if (!Array.isArray(result.candidates)) {
        throw new AiProviderCallError('PROVIDER_REJECTED');
      }

      const completed = await this.store.completeRun({
        organizationId: principal.organizationId,
        extractionRunId: run.id,
        externalJobId,
        canonicalBytes: artifactBundle.content,
        proposals: result.candidates,
        actorPersonId: principal.personId,
        actorSessionId: principal.sessionId,
      });

      if (completed.kind === 'NOT_FOUND') {
        throw new ForgeOpsError('NOT_FOUND', 'The extraction run is unavailable.');
      }
      if (completed.kind === 'SOURCE_TEXT_MISMATCH') {
        return { ...completed.run, candidates: [] };
      }
      if (completed.kind === 'ALREADY_TERMINAL') {
        return { ...completed.run, candidates: completed.candidates };
      }
      return { ...completed.run, candidates: completed.candidates };
    } catch (error) {
      if (error instanceof AiProviderCallError) {
        const failed = await this.store.failRun({
          organizationId: principal.organizationId,
          extractionRunId: run.id,
          failureCode: sanitizeExtractionProviderFailureCode(error.failureCode),
          externalJobId,
          actorPersonId: principal.personId,
          actorSessionId: principal.sessionId,
        });
        if (failed === null) {
          throw new ForgeOpsError('NOT_FOUND', 'The extraction run is unavailable.');
        }
        return { ...failed, candidates: [] };
      }
      throw error;
    }
  }

  /**
   * @deprecated Use `refreshExtractionRun`. Identical service method.
   */
  async completeExtractionRun(
    principal: AuthenticatedPrincipal,
    request: unknown,
  ): Promise<ExtractionRunWithCandidates> {
    return this.refreshExtractionRun(principal, request);
  }

  /**
   * Submit provider job with extractionRunId idempotency key; persist externalJobId;
   * return RUNNING without fetching results.
   */
  private async ensureSubmitted(
    principal: AuthenticatedPrincipal,
    run: ExtractionRun,
    canonicalBytes: Uint8Array,
  ): Promise<ExtractionRunWithCandidates> {
    if (run.externalJobId !== null) {
      const candidates = await this.store.listCandidates(principal.organizationId, run.id);
      return { ...run, candidates };
    }

    const canonicalText = new TextDecoder('utf-8', { fatal: true }).decode(canonicalBytes);
    try {
      const submitted = await this.ai.submitExtraction(
        {
          principal,
          action: 'tailoring.extraction.request',
          inputReference: {
            extractionRunId: run.id,
            documentRevisionId: run.documentRevisionId,
          },
          retrievalScope: {
            kind: 'DOCUMENT_REVISION',
            documentRevisionId: run.documentRevisionId,
          },
        },
        {
          extractionRunId: run.id,
          organizationId: principal.organizationId,
          documentRevisionId: run.documentRevisionId,
          originalSourceFileSha256: run.originalSourceFileSha256,
          canonicalContentSha256: run.canonicalContentSha256,
          canonicalText,
          rulePack: run.rulePack,
          analysisOptions: run.analysisOptions,
          contractVersion: run.contractVersion,
          jobType: run.jobType,
        },
      );

      if (submitted.organizationId !== principal.organizationId) {
        throw new AiProviderCallError('TENANT_MISMATCH');
      }
      if (submitted.extractionRunId !== run.id) {
        throw new AiProviderCallError('JOB_ID_MISMATCH');
      }
      const running = await this.store.markRunning(
        principal.organizationId,
        run.id,
        submitted.externalJobId,
      );
      if (running === null) {
        throw new ForgeOpsError('NOT_FOUND', 'The extraction run is unavailable.');
      }
      return { ...running, candidates: [] };
    } catch (error) {
      if (error instanceof AiProviderCallError) {
        const failed = await this.store.failRun({
          organizationId: principal.organizationId,
          extractionRunId: run.id,
          failureCode: sanitizeExtractionProviderFailureCode(error.failureCode),
          externalJobId: null,
          actorPersonId: principal.personId,
          actorSessionId: principal.sessionId,
        });
        if (failed === null) {
          throw new ForgeOpsError('NOT_FOUND', 'The extraction run is unavailable.');
        }
        return { ...failed, candidates: [] };
      }
      if (error instanceof ForgeOpsError && error.code === 'FORBIDDEN') {
        throw error;
      }
      throw error;
    }
  }

  private authorize(
    principal: AuthenticatedPrincipal,
    action:
      | 'tailoring.extraction.request'
      | 'tailoring.canonical_source.freeze'
      | 'tailoring.extraction.read'
      | 'tailoring.extraction.disposition'
      | 'tailoring.extraction.attest_empty'
      | 'tailoring.extraction.promote',
  ): void {
    this.policy.authorize({
      principal,
      action,
      resource: { organizationId: principal.organizationId },
    });
  }
}

function isTerminal(state: ExtractionRun['state']): boolean {
  switch (state) {
    case 'SUCCEEDED':
    case 'FAILED':
    case 'CANCELLED':
    case 'PROMOTED':
      return true;
    default:
      return false;
  }
}

function assertProviderEcho(
  organizationId: string,
  externalJobId: string,
  payload: { organizationId: string; externalJobId: string },
): void {
  if (payload.organizationId !== organizationId) {
    throw new AiProviderCallError('TENANT_MISMATCH');
  }
  if (payload.externalJobId !== externalJobId) {
    throw new AiProviderCallError('JOB_ID_MISMATCH');
  }
}

export type { RequirementCandidate };
