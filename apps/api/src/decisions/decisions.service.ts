// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import type { PolicyAction } from '@forgeops/policy';
import {
  DecisionCreateRequestSchema,
  DecisionDetailSchema,
  DecisionDraftAcceptanceRequestSchema,
  DecisionDraftAcceptanceResultSchema,
  DecisionRevisionCreateRequestSchema,
  type AuthenticatedPrincipal,
  type Decision,
  type DecisionDetail,
  type DecisionDraftAcceptanceResult,
  type DecisionRevision,
} from '@forgeops/shared';

import { ForgeOpsError } from '../common/http/forgeops-error';
import { AI_PROPOSAL_VALIDATOR, type AiProposalValidator } from '../ai/ai-proposal.validator';
import { DirectoryService } from '../directory/directory.service';
import { PolicyService } from '../policy/policy.service';
import { ProgramsService } from '../programs/programs.service';
import { RelationshipsService } from '../relationships/relationships.service';
import {
  DECISIONS_STORE,
  type DecisionSuggestionAnchor,
  type DecisionsStore,
} from './decisions.store';

@Injectable()
export class DecisionsService {
  constructor(
    @Inject(DECISIONS_STORE) private readonly store: DecisionsStore,
    @Inject(PolicyService) private readonly policy: PolicyService,
    @Inject(RelationshipsService) private readonly relationships: RelationshipsService,
    @Inject(ProgramsService) private readonly programs: ProgramsService,
    @Inject(DirectoryService) private readonly directory: DirectoryService,
    @Inject(AI_PROPOSAL_VALIDATOR) private readonly aiProposals: AiProposalValidator,
  ) {}

  private authorize(principal: AuthenticatedPrincipal, action: PolicyAction): void {
    const decision = this.policy.decide({
      principal: {
        organizationId: principal.organizationId,
        personId: principal.personId,
        roleKeys: principal.roleKeys,
      },
      action,
      resource: { organizationId: principal.organizationId },
    });
    if (decision.effect !== 'ALLOW') {
      throw new ForgeOpsError('FORBIDDEN', decision.reason ?? 'forbidden');
    }
  }

  async create(principal: AuthenticatedPrincipal, req: unknown): Promise<DecisionDetail> {
    this.authorize(principal, 'decision.create');
    const parsed = DecisionCreateRequestSchema.parse(req);

    await this.programs.assertProjectInOrganization(principal.organizationId, parsed.projectId);
    await this.directory.assertPeopleInOrganization(principal.organizationId, [
      parsed.decisionOwnerPersonId,
      parsed.decisionAuthorityPersonId,
      ...(parsed.consultedPersonIds ?? []),
    ]);

    const created = await this.store.createRootAndFirstRevision({
      organizationId: principal.organizationId,
      projectId: parsed.projectId,
      createdByPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      question: parsed.question,
      context: parsed.context ?? null,
      constraints: parsed.constraints ?? null,
      selectedOption: parsed.selectedOption,
      rationale: parsed.rationale,
      evidenceSummary: parsed.evidenceSummary ?? null,
      dissentOrUncertainty: parsed.dissentOrUncertainty ?? null,
      decisionOwnerPersonId: parsed.decisionOwnerPersonId,
      decisionAuthorityPersonId: parsed.decisionAuthorityPersonId,
      decisionDate: new Date(parsed.decisionDate),
      reconsiderationTrigger: parsed.reconsiderationTrigger ?? null,
      reviewDate: parsed.reviewDate ? new Date(parsed.reviewDate) : null,
      recordedByPersonId: principal.personId,
      alternatives: parsed.alternatives,
      consultedPersonIds: parsed.consultedPersonIds ?? [],
    });

    const detail = await this.loadDetail(principal, created.decision.id);
    if (!detail) throw new ForgeOpsError('INTERNAL', 'The created decision could not be loaded.');
    return detail;
  }

  async acceptAiDraftProposal(
    principal: AuthenticatedPrincipal,
    req: unknown,
  ): Promise<DecisionDraftAcceptanceResult> {
    this.authorize(principal, 'decision.create');
    const parsed = DecisionDraftAcceptanceRequestSchema.parse(req);
    const proposal = await this.aiProposals.validateDecisionProposalForAcceptance(
      principal,
      parsed.proposalId,
    );
    if (!proposal) {
      throw new ForgeOpsError('NOT_FOUND', 'The decision proposal was not found.');
    }

    const payload = parsed.editedPayload ?? proposal.payload;
    await this.programs.assertProjectInOrganization(principal.organizationId, payload.projectId);
    await this.directory.assertPeopleInOrganization(principal.organizationId, [
      payload.decisionOwnerPersonId,
      payload.decisionAuthorityPersonId,
      ...payload.consultedPersonIds,
    ]);

    const created = await this.store.createRootAndFirstRevision({
      organizationId: principal.organizationId,
      projectId: payload.projectId,
      createdByPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      question: payload.question,
      context: payload.context,
      constraints: payload.constraints,
      selectedOption: payload.selectedOption,
      rationale: payload.rationale,
      evidenceSummary: payload.evidenceSummary,
      dissentOrUncertainty: payload.dissentOrUncertainty,
      decisionOwnerPersonId: payload.decisionOwnerPersonId,
      decisionAuthorityPersonId: payload.decisionAuthorityPersonId,
      decisionDate: new Date(payload.decisionDate),
      reconsiderationTrigger: payload.reconsiderationTrigger,
      reviewDate: payload.reviewDate ? new Date(payload.reviewDate) : null,
      recordedByPersonId: principal.personId,
      alternatives: payload.alternatives,
      consultedPersonIds: payload.consultedPersonIds,
      originatingAiExecutionRecordId: proposal.aiExecutionRecordId,
      originatingAiProposalId: proposal.proposalId,
    });

    return DecisionDraftAcceptanceResultSchema.parse({
      proposalId: proposal.proposalId,
      aiExecutionRecordId: proposal.aiExecutionRecordId,
      decisionId: created.decision.id,
      decisionRevisionId: created.revision.id,
    });
  }

  async createRevision(
    principal: AuthenticatedPrincipal,
    decisionId: string,
    req: unknown,
  ): Promise<DecisionDetail> {
    this.authorize(principal, 'decision.revise');
    const parsed = DecisionRevisionCreateRequestSchema.parse(req);

    await this.directory.assertPeopleInOrganization(principal.organizationId, [
      parsed.decisionOwnerPersonId,
      parsed.decisionAuthorityPersonId,
      ...(parsed.consultedPersonIds ?? []),
    ]);
    await this.store.appendRevision({
      organizationId: principal.organizationId,
      decisionId,
      expectedRevisionNumber: parsed.expectedRevisionNumber,
      predecessorRevisionId: parsed.predecessorRevisionId,
      recordedByPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      question: parsed.question,
      context: parsed.context ?? null,
      constraints: parsed.constraints ?? null,
      selectedOption: parsed.selectedOption,
      rationale: parsed.rationale,
      evidenceSummary: parsed.evidenceSummary ?? null,
      dissentOrUncertainty: parsed.dissentOrUncertainty ?? null,
      decisionOwnerPersonId: parsed.decisionOwnerPersonId,
      decisionAuthorityPersonId: parsed.decisionAuthorityPersonId,
      decisionDate: new Date(parsed.decisionDate),
      reconsiderationTrigger: parsed.reconsiderationTrigger ?? null,
      reviewDate: parsed.reviewDate ? new Date(parsed.reviewDate) : null,
      alternatives: parsed.alternatives,
      consultedPersonIds: parsed.consultedPersonIds ?? [],
    });

    const detail = await this.loadDetail(principal, decisionId);
    if (!detail) throw new ForgeOpsError('NOT_FOUND', 'decision not found after revision');
    return detail;
  }

  async listByProject(principal: AuthenticatedPrincipal, projectId: string): Promise<Decision[]> {
    this.authorize(principal, 'decision.read');
    await this.programs.assertProjectInOrganization(principal.organizationId, projectId);
    return this.store.listByProject(principal.organizationId, projectId);
  }

  async listSuggestionAnchors(
    principal: AuthenticatedPrincipal,
    projectId: string,
  ): Promise<readonly DecisionSuggestionAnchor[]> {
    this.authorize(principal, 'decision.read');
    await this.programs.assertProjectInOrganization(principal.organizationId, projectId);
    return this.store.listSuggestionAnchors(principal.organizationId, projectId);
  }

  async getDetail(principal: AuthenticatedPrincipal, decisionId: string): Promise<DecisionDetail> {
    this.authorize(principal, 'decision.read');
    const detail = await this.loadDetail(principal, decisionId);
    if (!detail) throw new ForgeOpsError('NOT_FOUND', 'decision not found');
    return detail;
  }

  async resolvePinnedRevision(
    principal: AuthenticatedPrincipal,
    decisionId: string,
    revisionId: string,
  ): Promise<{ decision: Decision; revision: DecisionRevision } | null> {
    this.authorize(principal, 'decision.read');
    const loaded = await this.store.load(principal.organizationId, decisionId);
    if (!loaded) return null;
    const revision = loaded.revisions.find((candidate) => candidate.id === revisionId);
    return revision ? { decision: loaded.decision, revision } : null;
  }

  private async loadDetail(
    principal: AuthenticatedPrincipal,
    decisionId: string,
  ): Promise<DecisionDetail | null> {
    const loaded = await this.store.load(principal.organizationId, decisionId);
    if (!loaded) return null;

    const latest = loaded.revisions.at(-1);
    if (!latest) {
      throw new ForgeOpsError('INTERNAL', 'The decision has no revision history.');
    }

    const relationships = await this.relationships.list(principal);
    const active = relationships.filter((relationship) => relationship.effectiveState === 'ACTIVE');
    return DecisionDetailSchema.parse({
      decision: loaded.decision,
      latestRevision: latest,
      revisions: loaded.revisions,
      alternatives: loaded.alternatives.filter(
        (alternative) => alternative.decisionRevisionId === latest.id,
      ),
      consultedParticipants: loaded.consultedParticipants.filter(
        (participant) => participant.decisionRevisionId === latest.id,
      ),
      affectedLinks: active.filter(
        (relationship) =>
          relationship.type === 'AFFECTS' &&
          relationship.source.objectType === 'Decision' &&
          relationship.source.objectId === decisionId,
      ),
      evidenceLinks: active.filter(
        (relationship) =>
          relationship.type === 'EVIDENCE_FOR' &&
          relationship.target.objectType === 'Decision' &&
          relationship.target.objectId === decisionId,
      ),
    });
  }
}
