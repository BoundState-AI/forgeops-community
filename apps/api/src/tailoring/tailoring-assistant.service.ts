// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import {
  AssistantDispositionRequestSchema,
  TailoringAssistantInputSchema,
  TailoringAssistantProposalSchema,
  TailoringAssistantRequestSchema,
  type AssistantDisposition,
  type AssistantRun,
  type AuthenticatedPrincipal,
  type TailoringAssistantInput,
  type TailoringAssistantProposal,
} from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import { AiProviderCallError, TERRA_HIGH_REASONING_LEVEL } from '../ai/ai-provider.contract';
import { AiProviderGateway } from '../ai/ai-provider.gateway';
import { ForgeOpsError } from '../common/http/forgeops-error';
import { PolicyService } from '../policy/policy.service';
import {
  AssistantAdmissionError,
  AssistantContextConflictError,
  TAILORING_ASSISTANT_STORE,
  type TailoringAssistantStore,
} from './tailoring-assistant.store';

/**
 * Redact only caller/context-controlled text before it can enter a durable run
 * snapshot or model prompt. Immutable source text is intentionally excluded:
 * altering it would destroy the exact-source provenance this feature exists to
 * preserve. Provider credentials never enter an input object in the first
 * place.
 */
function apiCredentialPattern(): RegExp {
  return /\b(?:sk|rk|pk|sess|key)-[A-Za-z0-9_-]{12,}\b/gi;
}

function presignedUrlPattern(): RegExp {
  return /https?:\/\/[^\s"'<>]+(?:[?&](?:X-Amz-(?:Algorithm|Credential|Signature|Security-Token)|X-Goog-Signature|Signature|sig|se)=[^\s"'<>]+)/gi;
}

function publicProviderFailureMessage(failureCode: 'MODEL_UNAVAILABLE' | 'MODEL_TIMEOUT'): string {
  if (failureCode === 'MODEL_UNAVAILABLE') {
    return 'The tailoring assistant is temporarily unavailable.';
  }

  return 'The tailoring assistant timed out.';
}

function redactOperationalText(value: string): string {
  return value
    .replace(presignedUrlPattern(), '[REDACTED_PRESIGNED_URL]')
    .replace(apiCredentialPattern(), '[REDACTED_CREDENTIAL]');
}

function safeContextText(value: string | null): string | null {
  return value === null ? null : redactOperationalText(value);
}

function sortedJson(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortedJson);
  }

  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => Buffer.from(left, 'utf8').compare(Buffer.from(right, 'utf8')))
        .map(([key, child]) => [key, sortedJson(child)]),
    );
  }

  return value;
}

function sha256(value: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(sortedJson(value)), 'utf8')
    .digest('hex');
}

function sanitizedInput(
  input: Omit<TailoringAssistantInput, 'humanQuestion' | 'additionalContext'>,
  humanQuestion: string | null,
  additionalContext: string | null,
): TailoringAssistantInput {
  // Scope/evidence/scheme text is operational context rather than immutable
  // source quotation, so it is safe and necessary to redact credentials or an
  // expiring signed URL before passing or persisting it.
  return TailoringAssistantInputSchema.parse({
    ...input,
    tailoringScheme: {
      ...input.tailoringScheme,
      name: redactOperationalText(input.tailoringScheme.name),
      description: safeContextText(input.tailoringScheme.description),
      codes: input.tailoringScheme.codes.map((code) => ({
        ...code,
        label: redactOperationalText(code.label),
        definition: redactOperationalText(code.definition),
      })),
    },
    scopeClaims: input.scopeClaims.map((claim) => ({
      ...claim,
      statement: redactOperationalText(claim.statement),
      sourceLabel: safeContextText(claim.sourceLabel),
    })),
    evidenceSummaries: input.evidenceSummaries.map((evidence) => ({
      ...evidence,
      summary: redactOperationalText(evidence.summary),
      sourceLabel: safeContextText(evidence.sourceLabel),
    })),
    humanQuestion: safeContextText(humanQuestion),
    additionalContext: safeContextText(additionalContext),
  });
}

/**
 * The provider output is untrusted transport input too. Persist the validated,
 * allowlisted proposal fields, but redact operational secrets from every
 * free-text field before they become immutable provenance. Citations remain
 * exact source excerpts and are checked separately against the frozen source.
 */
function sanitizedProposal(proposal: TailoringAssistantProposal): TailoringAssistantProposal {
  return TailoringAssistantProposalSchema.parse({
    ...proposal,
    proposedRationale: safeContextText(proposal.proposedRationale),
    identifiedEvidenceNeeds: proposal.identifiedEvidenceNeeds.map(redactOperationalText),
    possibleGap: safeContextText(proposal.possibleGap),
    proposedClosureAction: safeContextText(proposal.proposedClosureAction),
    assumptions: proposal.assumptions.map(redactOperationalText),
    uncertainty: safeContextText(proposal.uncertainty),
  });
}

@Injectable()
export class TailoringAssistantService {
  constructor(
    @Inject(TAILORING_ASSISTANT_STORE)
    private readonly store: TailoringAssistantStore,
    @Inject(AiProviderGateway)
    private readonly ai: AiProviderGateway,
    @Inject(PolicyService)
    private readonly policy: PolicyService,
  ) {}

  /**
   * Commit the immutable run first, make the provider call with no transaction
   * open, then append exactly one proposal or visible failure in a new
   * transaction. The deliberate await boundaries are the transaction boundary.
   */
  async assist(principal: AuthenticatedPrincipal, request: unknown): Promise<AssistantRun> {
    this.authorize(principal, 'tailoring.assistant.request');

    const parsed = TailoringAssistantRequestSchema.safeParse(request);
    if (!parsed.success) {
      throw new ForgeOpsError('BAD_REQUEST', 'The tailoring assistant request is not well formed.');
    }

    const command = parsed.data;
    if (
      command.retryOfAssistantRunId !== null &&
      !(await this.store.retryIsAvailable(
        principal.organizationId,
        command.projectId,
        command.requirementSetId,
        command.sourceRequirementId,
        command.retryOfAssistantRunId,
      ))
    ) {
      throw new ForgeOpsError(
        'NOT_FOUND',
        'The prior assistant run is unavailable for this matrix cell.',
      );
    }

    const loaded = await this.store.loadContext(
      principal.organizationId,
      command.projectId,
      command.requirementSetId,
      command.sourceRequirementId,
    );

    if (loaded.kind === 'NOT_FOUND') {
      throw new ForgeOpsError('NOT_FOUND', 'The tailoring matrix cell is unavailable.');
    }

    if (loaded.kind === 'NO_ACTIVE_SCHEME') {
      throw new ForgeOpsError(
        'BAD_REQUEST',
        'An active tailoring scheme with defined codes is required before asking the assistant.',
      );
    }

    const input = sanitizedInput(
      {
        organizationId: principal.organizationId,
        programId: loaded.programId,
        projectId: command.projectId,
        requirementSetId: command.requirementSetId,
        sourceRequirementId: command.sourceRequirementId,
        requirement: loaded.requirement,
        currentAssessment: loaded.currentAssessment,
        tailoringScheme: loaded.tailoringScheme,
        scopeClaims: loaded.scopeClaims,
        evidenceSummaries: loaded.evidenceSummaries,
      },
      command.humanQuestion,
      command.additionalContext,
    );
    const route = this.ai.assistantRoute('TAILORING_PROPOSAL');
    let run: AssistantRun;
    try {
      run = await this.store.createRun({
        id: uuidv7(),
        organizationId: principal.organizationId,
        actorPersonId: principal.personId,
        actorSessionId: principal.sessionId,
        retryOfAssistantRunId: command.retryOfAssistantRunId,
        input,
        inputSha256: sha256(input),
        model: route.model,
        reasoningLevel: TERRA_HIGH_REASONING_LEVEL,
        promptTemplateVersion: route.promptTemplateVersion,
        requestedAt: new Date(),
      });
    } catch (error) {
      if (error instanceof AssistantAdmissionError) {
        throw new ForgeOpsError(
          'CONFLICT',
          error.reason === 'PENDING_CELL_RUN'
            ? 'A tailoring assistant request is already running for this matrix cell.'
            : 'Too many tailoring assistant requests were submitted; retry later.',
        );
      }

      if (error instanceof AssistantContextConflictError) {
        throw new ForgeOpsError(
          'VERSION_CONFLICT',
          'The tailoring context changed; reload the matrix before retrying the assistant.',
        );
      }

      throw error;
    }

    try {
      const rawProposal = await this.ai.proposeTailoring(
        {
          principal,
          action: 'tailoring.assistant.request',
          inputReference: {
            projectId: command.projectId,
            requirementSetId: command.requirementSetId,
            sourceRequirementId: command.sourceRequirementId,
            assistantRunId: run.id,
          },
          retrievalScope: { kind: 'PROJECT', projectId: command.projectId },
        },
        input,
      );

      const proposal = TailoringAssistantProposalSchema.safeParse(rawProposal);
      if (!proposal.success) {
        return this.fail(
          principal,
          run,
          'MALFORMED_OUTPUT',
          'The tailoring assistant returned an invalid structured proposal.',
        );
      }

      const sanitized = sanitizedProposal(proposal.data);

      const proposedCode =
        input.tailoringScheme.codes.find((code) => code.id === sanitized.proposedTailoringCodeId) ??
        null;

      if (sanitized.proposedTailoringCodeId !== null && proposedCode === null) {
        return this.fail(
          principal,
          run,
          'UNSUPPORTED_CODE',
          'The tailoring assistant proposed a code that is not defined by the selected scheme.',
        );
      }

      if (proposedCode?.requiresRationale && sanitized.proposedRationale === null) {
        return this.fail(
          principal,
          run,
          'MALFORMED_OUTPUT',
          'The tailoring assistant omitted the rationale required by its proposed tailoring code.',
        );
      }

      if (
        sanitized.citedSupportingSourceText.some(
          (citation) => !input.requirement.verbatimText.includes(citation),
        )
      ) {
        return this.fail(
          principal,
          run,
          'MALFORMED_OUTPUT',
          'The tailoring assistant returned a citation outside the immutable source requirement.',
        );
      }

      await this.store.recordProposal({
        organizationId: principal.organizationId,
        actorPersonId: principal.personId,
        actorSessionId: principal.sessionId,
        assistantRunId: run.id,
        proposal: sanitized,
        outputSha256: sha256(sanitized),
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
      // If the recorder threw a policy/allowlist denial, surface as forbidden.
      if (error instanceof ForgeOpsError && error.code === 'FORBIDDEN') {
        throw error;
      }
      return this.fail(
        principal,
        run,
        'MODEL_UNAVAILABLE',
        'The tailoring assistant is temporarily unavailable.',
      );
    }

    return this.requireRun(principal.organizationId, run.id);
  }

  async findRun(principal: AuthenticatedPrincipal, assistantRunId: string): Promise<AssistantRun> {
    this.authorize(principal, 'tailoring.requirements.read');
    return this.requireRun(principal.organizationId, assistantRunId);
  }

  async disposition(
    principal: AuthenticatedPrincipal,
    assistantRunId: string,
    request: unknown,
  ): Promise<AssistantDisposition> {
    this.authorize(principal, 'tailoring.assistant.disposition');

    const parsed = AssistantDispositionRequestSchema.safeParse(request);
    if (!parsed.success) {
      throw new ForgeOpsError('BAD_REQUEST', 'The assistant disposition is not well formed.');
    }

    const run = await this.store.findRun(principal.organizationId, assistantRunId);
    if (run === null) {
      throw new ForgeOpsError('NOT_FOUND', 'The tailoring assistant run is unavailable.');
    }
    if (run.proposal === null) {
      throw new ForgeOpsError(
        'BAD_REQUEST',
        'Only a completed assistant proposal can be adjudicated.',
      );
    }
    if (run.disposition !== null) {
      throw new ForgeOpsError(
        'VERSION_CONFLICT',
        'This assistant proposal has already been adjudicated.',
      );
    }

    const command = parsed.data;
    const assessment =
      command.action === 'EDIT_AND_ACCEPT'
        ? command.assessment
        : command.action === 'ACCEPT'
          ? {
              applicability: run.proposal.proposedApplicability,
              code: run.proposal.proposedTailoringCodeId,
              rationale: run.proposal.proposedRationale,
            }
          : null;
    const applicabilityRequestId =
      command.action === 'ACCEPT' || command.action === 'EDIT_AND_ACCEPT'
        ? (command.applicabilityRequestId ?? null)
        : null;
    const selectedCode =
      run.inputSnapshot.tailoringScheme.codes.find((code) => code.id === assessment?.code) ?? null;

    if (assessment !== null && assessment.code !== null && selectedCode === null) {
      throw new ForgeOpsError(
        'BAD_REQUEST',
        'The selected tailoring code is not defined by the proposal’s tailoring scheme.',
      );
    }

    if (selectedCode?.requiresRationale && assessment?.rationale === null) {
      throw new ForgeOpsError('BAD_REQUEST', 'The selected tailoring code requires a rationale.');
    }

    if (
      selectedCode?.requiresEvidence &&
      command.action !== 'REJECT' &&
      command.evidence.length === 0
    ) {
      throw new ForgeOpsError(
        'BAD_REQUEST',
        'The selected tailoring code requires at least one evidence link.',
      );
    }

    if (assessment?.applicability === 'NOT_APPLICABLE' && applicabilityRequestId === null) {
      throw new ForgeOpsError(
        'FORBIDDEN',
        'A NOT_APPLICABLE disposition from the assistant requires an independent approved applicability request.',
      );
    }

    const result = await this.store.recordDisposition({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      assistantRunId,
      action: command.action,
      rejectionReason: command.action === 'REJECT' ? command.rejectionReason : null,
      assessment,
      applicabilityRequestId,
      evidence: command.action === 'REJECT' ? [] : command.evidence,
    });

    if (result.kind === 'NOT_FOUND') {
      throw new ForgeOpsError('NOT_FOUND', 'The tailoring assistant run is unavailable.');
    }
    if (result.kind === 'NOT_PROPOSED') {
      throw new ForgeOpsError(
        'BAD_REQUEST',
        'Only a completed assistant proposal can be adjudicated.',
      );
    }
    if (result.kind === 'ALREADY_DISPOSED') {
      throw new ForgeOpsError(
        'VERSION_CONFLICT',
        'This assistant proposal has already been adjudicated.',
      );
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
        'The authoritative assessment changed; reload the matrix before accepting this proposal.',
        { currentAssessmentId: result.currentAssessmentId },
      );
    }
    if (result.kind === 'NA_APPROVAL_REQUIRED') {
      throw new ForgeOpsError(
        'FORBIDDEN',
        'A NOT_APPLICABLE disposition from the assistant requires an independent approved applicability request.',
      );
    }

    return result.disposition;
  }

  private async fail(
    principal: AuthenticatedPrincipal,
    run: AssistantRun,
    code: 'MODEL_UNAVAILABLE' | 'MODEL_TIMEOUT' | 'MALFORMED_OUTPUT' | 'UNSUPPORTED_CODE',
    message: string,
  ): Promise<AssistantRun> {
    await this.store.recordFailure({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      assistantRunId: run.id,
      failure: { code, message, occurredAt: new Date().toISOString() },
    });
    return this.requireRun(principal.organizationId, run.id);
  }

  private async requireRun(organizationId: string, assistantRunId: string): Promise<AssistantRun> {
    const run = await this.store.findRun(organizationId, assistantRunId);
    if (run === null) {
      throw new ForgeOpsError('NOT_FOUND', 'The tailoring assistant run is unavailable.');
    }
    return run;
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
