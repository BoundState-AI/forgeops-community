// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import {
  ActionRecordConfirmWorkItemRequestSchema,
  AdjudicationAdvisorAnswerRequestSchema,
  AdjudicationAdvisorProposalInputSchema,
  AdjudicationAdvisorProposalOutputSchema,
  AdjudicationAdvisorProposalRetryRequestSchema,
  AdjudicationAdvisorQuestionInputSchema,
  AdjudicationAdvisorQuestionOutputSchema,
  AdjudicationAdvisorQuestionRequestSchema,
  AdjudicationSessionCandidateQuerySchema,
  AdjudicationSessionCreateRequestSchema,
  AdjudicationSessionListQuerySchema,
  AdjudicationSessionPathSchema,
  AdjudicationStalenessListQuerySchema,
  AdjudicationStalenessResolveRequestSchema,
  AdjudicationJudgmentAcceptRequestSchema,
  SessionClaimCreateRequestSchema,
  SessionClaimSupersedeRequestSchema,
  selectEngagementPackReadinessMapping,
  type ActionRecord,
  type AdjudicationAdvisorProposalInput,
  type AdjudicationAdvisorProposalOutput,
  type AdjudicationAdvisorQuestionInput,
  type AdjudicationAdvisorRunFailure,
  type AdjudicationAdvisorRunSummary,
  type AdjudicationJudgmentAcceptRequest,
  type AdjudicationSession,
  type AdjudicationSessionCandidate,
  type AdjudicationSessionDetail,
  type AdjudicationSessionListItem,
  type AdjudicationSessionRequirement,
  type AdjudicationFreeze,
  type AdjudicationFreezePreview,
  type AdjudicationStalenessFlag,
  type AdjudicationStalenessResolution,
  type AuthenticatedPrincipal,
  type SessionClaim,
} from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import { AiProviderCallError, TERRA_HIGH_REASONING_LEVEL } from '../ai/ai-provider.contract';
import { AiProviderGateway } from '../ai/ai-provider.gateway';
import { ForgeOpsError } from '../common/http/forgeops-error';
import { PolicyService } from '../policy/policy.service';
import {
  ADJUDICATION_STORE,
  type AdjudicationPhase2Store,
  type AdjudicationStore,
} from './adjudication.store';

const API_CREDENTIAL_PATTERN = /\b(?:sk|rk|pk|sess|key)-[A-Za-z0-9_-]{12,}\b/i;
const PRESIGNED_URL_PATTERN =
  /https?:\/\/[^\s"'<>]+(?:[?&](?:X-Amz-(?:Algorithm|Credential|Signature|Security-Token)|X-Goog-Signature|Signature|sig|se)=[^\s"'<>]+)/i;

function canonicalizeJson(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalizeJson);
  }
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        // PostgreSQL uses the same UTF-8 byte order in
        // forgeops_adjudication_canonical_json_text. Avoid locale-dependent
        // ordering so a durable advisor-output SHA is portable and verifiable
        // on both sides of the database boundary.
        .sort(([left], [right]) => Buffer.from(left, 'utf8').compare(Buffer.from(right, 'utf8')))
        .map(([key, child]) => [key, canonicalizeJson(child)]),
    );
  }
  return value;
}

function sha256(value: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(canonicalizeJson(value)), 'utf8')
    .digest('hex');
}

function sha256Text(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

/** Inputs are rejected rather than silently redacted when exact immutable context would change. */
function containsSensitiveOperationalValue(value: unknown): boolean {
  if (typeof value === 'string') {
    return API_CREDENTIAL_PATTERN.test(value) || PRESIGNED_URL_PATTERN.test(value);
  }
  if (Array.isArray(value)) {
    return value.some(containsSensitiveOperationalValue);
  }
  if (typeof value === 'object' && value !== null) {
    return Object.values(value).some(containsSensitiveOperationalValue);
  }
  return false;
}

function assertSafeValue(value: unknown, message: string): void {
  if (containsSensitiveOperationalValue(value)) {
    throw new ForgeOpsError('BAD_REQUEST', message);
  }
}

function publicProviderFailureMessage(code: 'MODEL_UNAVAILABLE' | 'MODEL_TIMEOUT'): string {
  return code === 'MODEL_TIMEOUT'
    ? 'The adjudication advisor timed out.'
    : 'The adjudication advisor is temporarily unavailable.';
}

function assertSafeAdvisorContext(
  input: AdjudicationAdvisorQuestionInput | AdjudicationAdvisorProposalInput,
): void {
  // Source wording is immutable and must remain byte-for-byte verbatim. It
  // cannot be redacted without corrupting provenance, so reject it (and every
  // other persisted/model-bound field) before creating a run or calling a
  // provider when it contains an operational secret.
  assertSafeValue(input, 'Advisor context cannot contain API credentials or presigned URLs.');
}

function sameLocator(left: unknown, right: unknown): boolean {
  return JSON.stringify(canonicalizeJson(left)) === JSON.stringify(canonicalizeJson(right));
}

function validateInputCitations(
  citations: readonly {
    sourceKind: 'REQUIREMENT' | 'SESSION_CLAIM' | 'EVIDENCE_SUMMARY';
    sourceId: string;
    sourceTag: string | null;
    locator: unknown;
    quotedText: string;
  }[],
  input: AdjudicationAdvisorQuestionInput | AdjudicationAdvisorProposalInput,
): boolean {
  for (const citation of citations) {
    if (citation.sourceKind === 'REQUIREMENT') {
      if (
        citation.sourceId !== input.requirement.id ||
        !input.requirement.verbatimText.includes(citation.quotedText) ||
        (citation.sourceTag !== null && citation.sourceTag !== input.requirement.sourceTag) ||
        (citation.locator !== null && !sameLocator(citation.locator, input.requirement.locator))
      ) {
        return false;
      }
      continue;
    }
    if (citation.sourceKind === 'SESSION_CLAIM') {
      const claim = input.relevantClaims.find((candidate) => candidate.id === citation.sourceId);
      if (
        claim === undefined ||
        !claim.statement.includes(citation.quotedText) ||
        (citation.sourceTag !== null && citation.sourceTag !== claim.sourceLabel) ||
        citation.locator !== null
      ) {
        return false;
      }
      continue;
    }
    const evidence = input.linkedEvidenceSummaries.find(
      (candidate) => candidate.id === citation.sourceId,
    );
    if (
      evidence === undefined ||
      !evidence.summary.includes(citation.quotedText) ||
      (citation.sourceTag !== null && citation.sourceTag !== evidence.sourceLabel) ||
      citation.locator !== null
    ) {
      return false;
    }
  }
  return true;
}

function proposalHasOnlySupportedPhaseOneArtifacts(
  output: AdjudicationAdvisorProposalOutput,
  input: AdjudicationAdvisorProposalInput,
): boolean {
  // Phase 1 has exactly one source requirement and deliberately persists one
  // non-authoritative package/action pair. The package id is server-created;
  // a model must not invent one or extend the pair to another requirement.
  const [action] = output.proposedActions;
  return (
    output.proposedActions.length === 1 &&
    action !== undefined &&
    action.workPackageId === null &&
    action.sourceRequirementId === input.sourceRequirementId &&
    output.proposedWorkPackage.affectedSourceRequirementIds.length === 1 &&
    output.proposedWorkPackage.affectedSourceRequirementIds[0] === input.sourceRequirementId
  );
}

@Injectable()
export class AdjudicationService {
  constructor(
    @Inject(ADJUDICATION_STORE)
    private readonly store: AdjudicationStore,
    @Inject(AiProviderGateway)
    private readonly ai: AiProviderGateway,
    @Inject(PolicyService)
    private readonly policy: PolicyService,
  ) {}

  async list(
    principal: AuthenticatedPrincipal,
    query: unknown,
  ): Promise<readonly AdjudicationSessionListItem[]> {
    this.authorize(principal, 'adjudication.sessions.read');
    const parsed = AdjudicationSessionListQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw new ForgeOpsError('BAD_REQUEST', 'The adjudication session query is not well formed.');
    }
    return this.store.list(principal.organizationId, parsed.data);
  }

  async listCandidates(
    principal: AuthenticatedPrincipal,
    query: unknown,
  ): Promise<readonly AdjudicationSessionCandidate[]> {
    this.authorize(principal, 'adjudication.sessions.read');
    const parsed = AdjudicationSessionCandidateQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw new ForgeOpsError(
        'BAD_REQUEST',
        'The adjudication session candidate query is not well formed.',
      );
    }
    return this.store.listCandidates(principal.organizationId, parsed.data);
  }

  async detail(
    principal: AuthenticatedPrincipal,
    path: unknown,
  ): Promise<AdjudicationSessionDetail> {
    this.authorize(principal, 'adjudication.sessions.read');
    const parsed = AdjudicationSessionPathSchema.safeParse(path);
    if (!parsed.success) {
      throw new ForgeOpsError('BAD_REQUEST', 'The adjudication session path is not well formed.');
    }
    return this.requireDetail(principal, parsed.data.projectId, parsed.data.adjudicationSessionId);
  }

  async membership(
    principal: AuthenticatedPrincipal,
    path: unknown,
  ): Promise<readonly AdjudicationSessionRequirement[]> {
    this.authorize(principal, 'adjudication.sessions.read');
    const parsed = AdjudicationSessionPathSchema.safeParse(path);
    if (!parsed.success) {
      throw new ForgeOpsError('BAD_REQUEST', 'The adjudication session path is not well formed.');
    }
    return (this.store as AdjudicationPhase2Store).listMembership(
      principal.organizationId,
      parsed.data.projectId,
      parsed.data.adjudicationSessionId,
    );
  }

  async listStaleness(
    principal: AuthenticatedPrincipal,
    query: unknown,
  ): Promise<readonly AdjudicationStalenessFlag[]> {
    this.authorize(principal, 'adjudication.sessions.read');
    const parsed = AdjudicationStalenessListQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw new ForgeOpsError('BAD_REQUEST', 'The staleness review query is not well formed.');
    }
    return (this.store as AdjudicationPhase2Store).listStaleness(
      principal.organizationId,
      parsed.data,
    );
  }

  async freezePreview(
    principal: AuthenticatedPrincipal,
    path: unknown,
  ): Promise<AdjudicationFreezePreview> {
    this.authorize(principal, 'adjudication.sessions.read');
    const parsed = AdjudicationSessionPathSchema.safeParse(path);
    if (!parsed.success) {
      throw new ForgeOpsError('BAD_REQUEST', 'The adjudication session path is not well formed.');
    }
    const preview = await (this.store as AdjudicationPhase2Store).previewFreeze(
      principal.organizationId,
      parsed.data.projectId,
      parsed.data.adjudicationSessionId,
    );
    if (preview === null) {
      throw new ForgeOpsError('NOT_FOUND', 'The adjudication session is unavailable.');
    }
    return preview;
  }

  async freeze(principal: AuthenticatedPrincipal, path: unknown): Promise<AdjudicationFreeze> {
    this.authorize(principal, 'adjudication.sessions.manage');
    const parsed = AdjudicationSessionPathSchema.safeParse(path);
    if (!parsed.success) {
      throw new ForgeOpsError('BAD_REQUEST', 'The adjudication session path is not well formed.');
    }
    const result = await (this.store as AdjudicationPhase2Store).freeze(
      principal.organizationId,
      principal.personId,
      principal.sessionId,
      parsed.data.projectId,
      parsed.data.adjudicationSessionId,
    );
    if (result.kind === 'NOT_FOUND') {
      throw new ForgeOpsError('NOT_FOUND', 'The adjudication session is unavailable.');
    }
    if (result.kind === 'INCOMPLETE') {
      throw new ForgeOpsError(
        'BAD_REQUEST',
        'The adjudication session is not complete enough to freeze.',
        { freezePreview: result.preview },
      );
    }
    if (result.kind === 'ALREADY_FROZEN') {
      if (result.freeze !== null) {
        return result.freeze;
      }
      throw new ForgeOpsError(
        'VERSION_CONFLICT',
        'The adjudication session is already frozen; its immutable snapshot is unavailable.',
      );
    }
    return result.freeze;
  }

  async findFreeze(principal: AuthenticatedPrincipal, path: unknown): Promise<AdjudicationFreeze> {
    this.authorize(principal, 'adjudication.sessions.read');
    const parsed = AdjudicationSessionPathSchema.safeParse(path);
    if (!parsed.success) {
      throw new ForgeOpsError('BAD_REQUEST', 'The adjudication session path is not well formed.');
    }
    const freeze = await (this.store as AdjudicationPhase2Store).findFreeze(
      principal.organizationId,
      parsed.data.projectId,
      parsed.data.adjudicationSessionId,
    );
    if (freeze === null) {
      throw new ForgeOpsError('NOT_FOUND', 'The adjudication freeze is unavailable.');
    }
    return freeze;
  }

  async resolveStaleness(
    principal: AuthenticatedPrincipal,
    request: unknown,
  ): Promise<AdjudicationStalenessResolution> {
    this.authorize(principal, 'adjudication.judgments.record');
    const parsed = AdjudicationStalenessResolveRequestSchema.safeParse(request);
    if (!parsed.success) {
      throw new ForgeOpsError(
        'BAD_REQUEST',
        'The staleness resolution request is not well formed.',
      );
    }
    assertSafeValue(
      parsed.data,
      'Staleness resolutions cannot contain API credentials or presigned URLs.',
    );
    const result = await (this.store as AdjudicationPhase2Store).resolveStaleness(
      principal.organizationId,
      principal.personId,
      principal.sessionId,
      parsed.data,
    );
    if (result.kind === 'NOT_FOUND') {
      throw new ForgeOpsError('NOT_FOUND', 'The staleness review flag is unavailable.');
    }
    if (result.kind === 'ALREADY_RESOLVED') {
      throw new ForgeOpsError(
        'VERSION_CONFLICT',
        'The staleness review flag was already resolved; reload the review queue.',
      );
    }
    return result.resolution;
  }

  async createSession(
    principal: AuthenticatedPrincipal,
    request: unknown,
  ): Promise<AdjudicationSession> {
    this.authorize(principal, 'adjudication.sessions.manage');
    const parsed = AdjudicationSessionCreateRequestSchema.safeParse(request);
    if (!parsed.success) {
      throw new ForgeOpsError(
        'BAD_REQUEST',
        'The adjudication session request is not well formed.',
      );
    }
    const result = await this.store.createSession(
      principal.organizationId,
      principal.personId,
      principal.sessionId,
      parsed.data,
    );
    if (result.kind === 'NOT_FOUND') {
      throw new ForgeOpsError(
        'NOT_FOUND',
        'The selected project or source requirement is unavailable.',
      );
    }
    if (result.kind === 'PACK_UNAVAILABLE') {
      throw new ForgeOpsError(
        'BAD_REQUEST',
        'An immutable engagement-pack revision is required for this requirement set.',
      );
    }
    if (result.kind === 'LEGACY_AUTHORITY_EXISTS') {
      throw new ForgeOpsError(
        'VERSION_CONFLICT',
        'A legacy tailoring assessment already governs this requirement; a generic session cannot create dual authority.',
      );
    }
    if (result.kind === 'NATIVE_AUTHORITY_EXISTS') {
      throw new ForgeOpsError(
        'VERSION_CONFLICT',
        'A current native contract judgment already governs this requirement; a new Phase 1 session cannot create duplicate authority.',
      );
    }
    if (result.kind === 'ACTIVE_SESSION_EXISTS') {
      throw new ForgeOpsError(
        'VERSION_CONFLICT',
        'An active adjudication session already exists for this requirement; continue that controlled record instead of opening parallel authority.',
      );
    }
    return result.session;
  }

  async recordClaim(principal: AuthenticatedPrincipal, request: unknown): Promise<SessionClaim> {
    this.authorize(principal, 'adjudication.claims.record');
    const supersede = SessionClaimSupersedeRequestSchema.safeParse(request);
    const created = supersede.success
      ? supersede
      : SessionClaimCreateRequestSchema.safeParse(request);
    if (!created.success) {
      throw new ForgeOpsError('BAD_REQUEST', 'The session claim request is not well formed.');
    }
    assertSafeValue(
      created.data,
      'Session claims cannot contain API credentials or presigned URLs.',
    );
    const result = await this.store.recordClaim(
      principal.organizationId,
      principal.personId,
      principal.sessionId,
      created.data,
    );
    if (result.kind === 'NOT_FOUND') {
      throw new ForgeOpsError('NOT_FOUND', 'The adjudication session is unavailable.');
    }
    if (result.kind === 'PREDECESSOR_CONFLICT') {
      throw new ForgeOpsError(
        'VERSION_CONFLICT',
        'The claim changed; reload before superseding it.',
      );
    }
    if (result.kind === 'CONTEXT_LIMIT_EXCEEDED') {
      throw new ForgeOpsError(
        'BAD_REQUEST',
        'An adjudication session cannot contain more than 100 current claims.',
      );
    }
    return result.claim;
  }

  /**
   * Persist a run, then await the model entirely outside a database
   * transaction, then append a question/failure in a new transaction.
   */
  async askFocusedQuestion(
    principal: AuthenticatedPrincipal,
    request: unknown,
  ): Promise<AdjudicationAdvisorRunSummary> {
    this.authorize(principal, 'adjudication.advisor.request');
    const parsed = AdjudicationAdvisorQuestionRequestSchema.safeParse(request);
    if (!parsed.success) {
      throw new ForgeOpsError('BAD_REQUEST', 'The advisor question request is not well formed.');
    }
    const command = parsed.data;
    const detail = await this.requireDetail(
      principal,
      command.projectId,
      command.adjudicationSessionId,
    );
    if (detail.session.sourceRequirementId !== command.sourceRequirementId) {
      throw new ForgeOpsError(
        'NOT_FOUND',
        'The source requirement is unavailable in this session.',
      );
    }
    const input = AdjudicationAdvisorQuestionInputSchema.parse({
      ...this.contextFor(detail),
      operation: 'ASK_FOCUSED_QUESTION',
      humanQuestion: command.humanQuestion,
      additionalContext: command.additionalContext,
    });
    assertSafeAdvisorContext(input);
    const run = await this.createQuestionRun(principal, command.retryOfAssistantRunId, input);

    try {
      const raw = await this.ai.askAdjudicationQuestion(
        {
          principal,
          action: 'adjudication.advisor.request',
          inputReference: {
            adjudicationSessionId: command.adjudicationSessionId,
            sourceRequirementId: command.sourceRequirementId,
            assistantRunId: run.id,
          },
          retrievalScope: { kind: 'NONE' },
        },
        input,
        (output) =>
          validateInputCitations(output.citedSupportingSourceText, input) &&
          !containsSensitiveOperationalValue(output),
      );

      const output = AdjudicationAdvisorQuestionOutputSchema.safeParse(raw);
      if (
        !output.success ||
        !validateInputCitations(output.success ? output.data.citedSupportingSourceText : [], input)
      ) {
        return this.fail(
          principal,
          run,
          'MALFORMED_OUTPUT',
          'The adjudication advisor returned an invalid focused question.',
        );
      }
      if (containsSensitiveOperationalValue(output.data)) {
        return this.fail(
          principal,
          run,
          'MALFORMED_OUTPUT',
          'The adjudication advisor returned unsafe operational text.',
        );
      }
      return await this.store.recordQuestion({
        organizationId: principal.organizationId,
        actorPersonId: principal.personId,
        actorSessionId: principal.sessionId,
        assistantRunId: run.id,
        output: output.data,
        outputSha256: sha256(output.data),
      });
    } catch (error) {
      if (
        error instanceof AiProviderCallError &&
        (error.failureCode === 'MODEL_UNAVAILABLE' || error.failureCode === 'MODEL_TIMEOUT')
      ) {
        return this.fail(
          principal,
          run,
          error.failureCode,
          publicProviderFailureMessage(error.failureCode),
        );
      }
      if (error instanceof ForgeOpsError && error.code === 'FORBIDDEN') {
        throw error;
      }
      return this.fail(
        principal,
        run,
        'MODEL_UNAVAILABLE',
        'The adjudication advisor is temporarily unavailable.',
      );
    }
  }

  /** The exact raw answer is stored before the model receives its proposal prompt. */
  async answerAndPropose(
    principal: AuthenticatedPrincipal,
    request: unknown,
  ): Promise<AdjudicationAdvisorRunSummary> {
    this.authorize(principal, 'adjudication.advisor.request');
    const parsed = AdjudicationAdvisorAnswerRequestSchema.safeParse(request);
    if (!parsed.success) {
      throw new ForgeOpsError('BAD_REQUEST', 'The advisor answer request is not well formed.');
    }
    const command = parsed.data;
    const detail = await this.requireDetail(
      principal,
      command.projectId,
      command.adjudicationSessionId,
    );
    const questionTurn = detail.advisorTurns.find(
      (turn) => turn.id === command.advisorQuestionTurnId && turn.kind === 'ASSISTANT_QUESTION',
    );
    if (questionTurn === undefined || questionTurn.question === null) {
      throw new ForgeOpsError('NOT_FOUND', 'The focused advisor question is unavailable.');
    }
    const answerTurnId = uuidv7();
    const input = AdjudicationAdvisorProposalInputSchema.parse({
      ...this.contextFor(detail),
      operation: 'PROPOSE_AFTER_ANSWER',
      advisorQuestionTurnId: questionTurn.id,
      question: questionTurn.question,
      advisorAnswerTurnId: answerTurnId,
      answer: { answer: command.answer },
      additionalContext: command.additionalContext,
    });
    assertSafeAdvisorContext(input);
    const result = await this.store.createAnswerAndProposalRun({
      ...this.runCreate(principal, command.retryOfAssistantRunId, input),
      questionTurnId: questionTurn.id,
      answerTurnId,
      answer: command.answer,
      answerSha256: sha256Text(command.answer),
    });
    const run = this.requireCreatedAnswerRun(result);

    try {
      const raw = await this.ai.proposeAdjudication(
        {
          principal,
          action: 'adjudication.advisor.request',
          inputReference: {
            adjudicationSessionId: command.adjudicationSessionId,
            sourceRequirementId: input.sourceRequirementId,
            assistantRunId: run.id,
          },
          retrievalScope: { kind: 'NONE' },
        },
        input,
        (output) => this.proposalOutputIsAdmissible(output, input),
      );

      const output = AdjudicationAdvisorProposalOutputSchema.safeParse(raw);
      if (!output.success) {
        return this.fail(
          principal,
          run,
          'MALFORMED_OUTPUT',
          'The adjudication advisor returned an invalid structured proposal.',
        );
      }
      if (
        !proposalHasOnlySupportedPhaseOneArtifacts(output.data, input) ||
        !validateInputCitations(output.data.citedSupportingSourceText, input)
      ) {
        return this.fail(
          principal,
          run,
          'MALFORMED_OUTPUT',
          'The advisor proposal used an unsupported Phase 1 artifact or citation.',
        );
      }
      if (!this.supportsDefinedCode(output.data, input)) {
        return this.fail(
          principal,
          run,
          'UNSUPPORTED_CODE',
          'The advisor proposal selected a tailoring code outside the session scheme.',
        );
      }
      if (containsSensitiveOperationalValue(output.data)) {
        return this.fail(
          principal,
          run,
          'MALFORMED_OUTPUT',
          'The adjudication advisor returned unsafe operational text.',
        );
      }
      return await this.store.recordProposal({
        organizationId: principal.organizationId,
        actorPersonId: principal.personId,
        actorSessionId: principal.sessionId,
        assistantRunId: run.id,
        output: output.data,
        outputSha256: sha256(output.data),
      });
    } catch (error) {
      if (
        error instanceof AiProviderCallError &&
        (error.failureCode === 'MODEL_UNAVAILABLE' || error.failureCode === 'MODEL_TIMEOUT')
      ) {
        return this.fail(
          principal,
          run,
          error.failureCode,
          publicProviderFailureMessage(error.failureCode),
        );
      }
      if (error instanceof ForgeOpsError && error.code === 'FORBIDDEN') {
        throw error;
      }
      return this.fail(
        principal,
        run,
        'MODEL_UNAVAILABLE',
        'The adjudication advisor is temporarily unavailable.',
      );
    }
  }

  /**
   * Retry only a failed proposal transport. The original question and exact
   * answer remain the immutable transcript; this creates a new run linked to
   * the failed run instead of appending a fabricated second answer.
   */
  async retryProposal(
    principal: AuthenticatedPrincipal,
    request: unknown,
  ): Promise<AdjudicationAdvisorRunSummary> {
    this.authorize(principal, 'adjudication.advisor.request');
    const parsed = AdjudicationAdvisorProposalRetryRequestSchema.safeParse(request);
    if (!parsed.success) {
      throw new ForgeOpsError(
        'BAD_REQUEST',
        'The advisor proposal retry request is not well formed.',
      );
    }
    const command = parsed.data;
    const input = await this.store.loadFailedProposalRetryInput(
      principal.organizationId,
      command.projectId,
      command.adjudicationSessionId,
      command.retryOfAssistantRunId,
    );
    if (input === null) {
      throw new ForgeOpsError(
        'NOT_FOUND',
        'The failed advisor proposal run is unavailable for retry.',
      );
    }
    assertSafeAdvisorContext(input);
    const run = await this.createQuestionRun(principal, command.retryOfAssistantRunId, input);

    try {
      const raw = await this.ai.proposeAdjudication(
        {
          principal,
          action: 'adjudication.advisor.request',
          inputReference: {
            adjudicationSessionId: command.adjudicationSessionId,
            sourceRequirementId: input.sourceRequirementId,
            assistantRunId: run.id,
          },
          retrievalScope: { kind: 'NONE' },
        },
        input,
        (output) => this.proposalOutputIsAdmissible(output, input),
      );
      const output = AdjudicationAdvisorProposalOutputSchema.safeParse(raw);
      if (!output.success) {
        return this.fail(
          principal,
          run,
          'MALFORMED_OUTPUT',
          'The adjudication advisor returned an invalid structured proposal.',
        );
      }
      if (
        !proposalHasOnlySupportedPhaseOneArtifacts(output.data, input) ||
        !validateInputCitations(output.data.citedSupportingSourceText, input)
      ) {
        return this.fail(
          principal,
          run,
          'MALFORMED_OUTPUT',
          'The advisor proposal used an unsupported Phase 1 artifact or citation.',
        );
      }
      if (!this.supportsDefinedCode(output.data, input)) {
        return this.fail(
          principal,
          run,
          'UNSUPPORTED_CODE',
          'The advisor proposal selected a tailoring code outside the session scheme.',
        );
      }
      if (containsSensitiveOperationalValue(output.data)) {
        return this.fail(
          principal,
          run,
          'MALFORMED_OUTPUT',
          'The adjudication advisor returned unsafe operational text.',
        );
      }
      return await this.store.recordProposal({
        organizationId: principal.organizationId,
        actorPersonId: principal.personId,
        actorSessionId: principal.sessionId,
        assistantRunId: run.id,
        output: output.data,
        outputSha256: sha256(output.data),
      });
    } catch (error) {
      if (
        error instanceof AiProviderCallError &&
        (error.failureCode === 'MODEL_UNAVAILABLE' || error.failureCode === 'MODEL_TIMEOUT')
      ) {
        return this.fail(
          principal,
          run,
          error.failureCode,
          publicProviderFailureMessage(error.failureCode),
        );
      }
      if (error instanceof ForgeOpsError && error.code === 'FORBIDDEN') {
        throw error;
      }
      return this.fail(
        principal,
        run,
        'MODEL_UNAVAILABLE',
        'The adjudication advisor is temporarily unavailable.',
      );
    }
  }

  async acceptJudgments(principal: AuthenticatedPrincipal, request: unknown) {
    this.authorize(principal, 'adjudication.judgments.record');
    const parsed = AdjudicationJudgmentAcceptRequestSchema.safeParse(request);
    if (!parsed.success) {
      throw new ForgeOpsError(
        'BAD_REQUEST',
        'The authoritative judgment request is not well formed.',
      );
    }
    assertSafeValue(
      parsed.data,
      'Authoritative judgment facts cannot contain API credentials or presigned URLs.',
    );
    const detail = await this.requireDetail(
      principal,
      parsed.data.projectId,
      parsed.data.adjudicationSessionId,
    );
    if (detail.session.sourceRequirementId !== parsed.data.sourceRequirementId) {
      throw new ForgeOpsError(
        'NOT_FOUND',
        'The source requirement is unavailable in this session.',
      );
    }
    const code = parsed.data.contractDisposition.tailoringCodeId;
    const selectedCode = detail.tailoringScheme.codes.find((candidate) => candidate.id === code);
    if (
      parsed.data.contractDisposition.tailoringSchemeId !== detail.tailoringScheme.id ||
      (code !== null && selectedCode === undefined)
    ) {
      throw new ForgeOpsError(
        'BAD_REQUEST',
        'The selected tailoring code is not defined by this session’s scheme.',
      );
    }
    if (
      selectedCode?.requiresRationale === true &&
      parsed.data.contractDisposition.rationale === null
    ) {
      throw new ForgeOpsError('BAD_REQUEST', 'The selected tailoring code requires a rationale.');
    }
    this.requirePackReadinessPrerequisites(detail, parsed.data.executionReadiness);
    // Confidence is intentionally absent from authorization. This command is
    // accepted only after policy authorization above, even when its human facts
    // say confidence is CONFIRMED.
    const result = await this.store.recordJudgments({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      request: parsed.data,
    });
    if (result.kind === 'NOT_FOUND') {
      throw new ForgeOpsError('NOT_FOUND', 'The adjudication session is unavailable.');
    }
    if (result.kind === 'PROPOSAL_UNAVAILABLE') {
      throw new ForgeOpsError(
        'BAD_REQUEST',
        'The advisor proposal is unavailable for this session.',
      );
    }
    if (result.kind === 'PREDECESSOR_CONFLICT') {
      throw new ForgeOpsError(
        'VERSION_CONFLICT',
        'The current judgment changed; reload before accepting.',
      );
    }
    if (result.kind === 'ACTION_UNAVAILABLE') {
      throw new ForgeOpsError(
        'BAD_REQUEST',
        'An open action must belong to the selected advisor proposal and be eligible for acceptance.',
      );
    }
    return result.judgments;
  }

  async confirmAction(principal: AuthenticatedPrincipal, request: unknown): Promise<ActionRecord> {
    this.authorize(principal, 'adjudication.actions.confirm');
    const parsed = ActionRecordConfirmWorkItemRequestSchema.safeParse(request);
    if (!parsed.success) {
      throw new ForgeOpsError('BAD_REQUEST', 'The action confirmation request is not well formed.');
    }
    const result = await this.store.confirmAction({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      ...parsed.data,
    });
    if (result.kind === 'NOT_FOUND') {
      throw new ForgeOpsError('NOT_FOUND', 'The action record is unavailable.');
    }
    if (result.kind === 'NOT_ACCEPTED') {
      throw new ForgeOpsError(
        'BAD_REQUEST',
        'A proposed action must be accepted by a human before it can be confirmed.',
      );
    }
    if (result.kind === 'WORK_ITEM_UNAVAILABLE') {
      throw new ForgeOpsError(
        'NOT_FOUND',
        'The selected work item is unavailable in this project.',
      );
    }
    return result.action;
  }

  private contextFor(detail: AdjudicationSessionDetail) {
    return {
      organizationId: detail.session.organizationId,
      programId: detail.session.programId,
      projectId: detail.session.projectId,
      adjudicationSessionId: detail.session.id,
      requirementSetId: detail.session.requirementSetId,
      sourceRequirementId: detail.session.sourceRequirementId,
      engagementPackRevision: detail.engagementPackRevision,
      requirement: detail.requirement,
      currentAssessment: detail.currentAssessment,
      tailoringScheme: detail.tailoringScheme,
      // The workbench retains claim history, but each new advisor run is
      // grounded only in the currently effective revisions. This matches the
      // immutable input-snapshot database guard and prevents a superseded
      // claim from silently re-entering model context.
      relevantClaims: detail.claims.filter((claim) => claim.supersededAt === null),
      linkedEvidenceSummaries: detail.linkedEvidenceSummaries,
    };
  }

  private runCreate(
    principal: AuthenticatedPrincipal,
    retryOfAssistantRunId: string | null,
    input: AdjudicationAdvisorQuestionInput | AdjudicationAdvisorProposalInput,
  ) {
    const route = this.ai.assistantRoute(
      input.operation === 'ASK_FOCUSED_QUESTION'
        ? 'ADJUDICATION_FOCUSED_QUESTION'
        : 'ADJUDICATION_PROPOSAL',
    );
    return {
      id: uuidv7(),
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      retryOfAssistantRunId,
      input,
      inputSha256: sha256(input),
      model: route.model,
      reasoningLevel: TERRA_HIGH_REASONING_LEVEL,
      promptTemplateVersion: route.promptTemplateVersion,
      requestedAt: new Date(),
    } as const;
  }

  private async createQuestionRun(
    principal: AuthenticatedPrincipal,
    retryOfAssistantRunId: string | null,
    input: AdjudicationAdvisorQuestionInput | AdjudicationAdvisorProposalInput,
  ): Promise<AdjudicationAdvisorRunSummary> {
    const result = await this.store.createQuestionRun(
      this.runCreate(principal, retryOfAssistantRunId, input),
    );
    if (result.kind === 'NOT_FOUND') {
      throw new ForgeOpsError('NOT_FOUND', 'The adjudication session is unavailable.');
    }
    if (result.kind === 'RETRY_UNAVAILABLE') {
      throw new ForgeOpsError(
        'NOT_FOUND',
        'The failed prior advisor run is unavailable for retry.',
      );
    }
    if (result.kind === 'ADVISOR_CYCLE_ACTIVE') {
      throw new ForgeOpsError(
        'VERSION_CONFLICT',
        'An advisor question or proposal already owns this transcript; reload before requesting more advice.',
      );
    }
    if (result.kind === 'CONTEXT_CONFLICT') {
      throw new ForgeOpsError(
        'VERSION_CONFLICT',
        'Session context changed; reload before requesting advice.',
      );
    }
    return result.run;
  }

  private requireCreatedAnswerRun(
    result: Awaited<ReturnType<AdjudicationStore['createAnswerAndProposalRun']>>,
  ) {
    if (result.kind === 'NOT_FOUND') {
      throw new ForgeOpsError('NOT_FOUND', 'The adjudication session is unavailable.');
    }
    if (result.kind === 'QUESTION_UNAVAILABLE') {
      throw new ForgeOpsError(
        'VERSION_CONFLICT',
        'The advisor question has already been answered or is unavailable.',
      );
    }
    if (result.kind === 'RETRY_UNAVAILABLE') {
      throw new ForgeOpsError(
        'NOT_FOUND',
        'The failed prior advisor run is unavailable for retry.',
      );
    }
    if (result.kind === 'CONTEXT_CONFLICT') {
      throw new ForgeOpsError(
        'VERSION_CONFLICT',
        'Session context changed; reload before requesting advice.',
      );
    }
    return result.run;
  }

  private async fail(
    principal: AuthenticatedPrincipal,
    run: AdjudicationAdvisorRunSummary,
    code: AdjudicationAdvisorRunFailure['code'],
    message: string,
  ): Promise<AdjudicationAdvisorRunSummary> {
    return this.store.recordFailure({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      assistantRunId: run.id,
      failure: { code, message, occurredAt: new Date().toISOString() },
    });
  }

  private async requireDetail(
    principal: AuthenticatedPrincipal,
    projectId: string,
    adjudicationSessionId: string,
  ): Promise<AdjudicationSessionDetail> {
    const detail = await this.store.findDetail(
      principal.organizationId,
      projectId,
      adjudicationSessionId,
    );
    if (detail === null) {
      throw new ForgeOpsError('NOT_FOUND', 'The adjudication session is unavailable.');
    }
    return detail;
  }

  private supportsDefinedCode(
    output: AdjudicationAdvisorProposalOutput | null,
    input: AdjudicationAdvisorProposalInput,
  ): boolean {
    if (output === null) {
      return false;
    }
    const contract = output.proposedContractDisposition;
    return (
      contract.tailoringSchemeId === input.tailoringScheme.id &&
      (contract.tailoringCodeId === null ||
        input.tailoringScheme.codes.some((code) => code.id === contract.tailoringCodeId))
    );
  }

  private proposalOutputIsAdmissible(
    output: AdjudicationAdvisorProposalOutput,
    input: AdjudicationAdvisorProposalInput,
  ): boolean {
    return (
      proposalHasOnlySupportedPhaseOneArtifacts(output, input) &&
      validateInputCitations(output.citedSupportingSourceText, input) &&
      this.supportsDefinedCode(output, input) &&
      !containsSensitiveOperationalValue(output)
    );
  }

  private requirePackReadinessPrerequisites(
    detail: AdjudicationSessionDetail,
    readiness: AdjudicationJudgmentAcceptRequest['executionReadiness'],
  ): void {
    const mapping = selectEngagementPackReadinessMapping(
      detail.engagementPackRevision.configuration,
      readiness,
    );
    if (mapping === null) {
      throw new ForgeOpsError(
        'BAD_REQUEST',
        'The execution-readiness facts do not select exactly one immutable engagement-pack mapping.',
      );
    }
    if (mapping.requiresLifecycleTrigger && readiness.lifecycleTrigger === null) {
      throw new ForgeOpsError(
        'BAD_REQUEST',
        'The selected readiness mapping requires a lifecycle trigger.',
      );
    }
    if (mapping.requiresOpenAction && readiness.openActionRecordIds.length === 0) {
      throw new ForgeOpsError(
        'BAD_REQUEST',
        'The selected readiness mapping requires at least one open action.',
      );
    }
  }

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
