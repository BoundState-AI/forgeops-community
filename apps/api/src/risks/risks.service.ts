// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import type { PolicyAction } from '@forgeops/policy';
import {
  RiskCreateRequestSchema,
  RiskDetailSchema,
  RiskRevisionCreateRequestSchema,
  riskTransitionAllowed,
  type AuthenticatedPrincipal,
  type Risk,
  type RiskDetail,
  type RiskRevision,
} from '@forgeops/shared';

import { ForgeOpsError } from '../common/http/forgeops-error';
import { DirectoryService } from '../directory/directory.service';
import { PolicyService } from '../policy/policy.service';
import { ProgramsService } from '../programs/programs.service';
import { RelationshipsService } from '../relationships/relationships.service';
import { RISKS_STORE, type RisksStore } from './risks.store';

@Injectable()
export class RisksService {
  constructor(
    @Inject(RISKS_STORE) private readonly store: RisksStore,
    @Inject(PolicyService) private readonly policy: PolicyService,
    @Inject(RelationshipsService) private readonly relationships: RelationshipsService,
    @Inject(ProgramsService) private readonly programs: ProgramsService,
    @Inject(DirectoryService) private readonly directory: DirectoryService,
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

  async create(principal: AuthenticatedPrincipal, req: unknown): Promise<RiskDetail> {
    this.authorize(principal, 'risk.create');
    const parsed = RiskCreateRequestSchema.parse(req);

    await this.programs.assertProjectInOrganization(principal.organizationId, parsed.projectId);
    await this.directory.assertPeopleInOrganization(principal.organizationId, [
      parsed.mitigationOwnerPersonId,
    ]);

    const created = await this.store.createRootAndFirstRevision({
      organizationId: principal.organizationId,
      projectId: parsed.projectId,
      createdByPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      title: parsed.title,
      description: parsed.description,
      cause: parsed.cause,
      event: parsed.event,
      consequence: parsed.consequence,
      likelihood: parsed.likelihood,
      severity: parsed.severity,
      detectability: parsed.detectability ?? null,
      mitigationOwnerPersonId: parsed.mitigationOwnerPersonId,
      mitigationPlan: parsed.mitigationPlan,
      residualLikelihood: parsed.residualLikelihood ?? null,
      residualSeverity: parsed.residualSeverity ?? null,
      reviewDate: new Date(parsed.reviewDate),
      state: parsed.state,
      rationale: parsed.rationale,
      recordedByPersonId: principal.personId,
    });

    const detail = await this.loadDetail(principal, created.risk.id);
    if (!detail) throw new ForgeOpsError('INTERNAL', 'The created risk could not be loaded.');
    return detail;
  }

  async createRevision(
    principal: AuthenticatedPrincipal,
    riskId: string,
    req: unknown,
  ): Promise<RiskDetail> {
    this.authorize(principal, 'risk.revise');
    const parsed = RiskRevisionCreateRequestSchema.parse(req);

    await this.directory.assertPeopleInOrganization(principal.organizationId, [
      parsed.mitigationOwnerPersonId,
    ]);

    const current = await this.store.load(principal.organizationId, riskId);
    if (!current) {
      throw new ForgeOpsError('NOT_FOUND', 'risk not found');
    }
    const latest = current.revisions.at(-1);
    if (!latest) {
      throw new ForgeOpsError('INTERNAL', 'The risk has no revision history.');
    }

    if (parsed.expectedRevisionNumber !== latest.revisionNumber + 1) {
      throw new ForgeOpsError('CONFLICT', 'stale predecessor revision');
    }
    if (parsed.predecessorRevisionId !== latest.id) {
      throw new ForgeOpsError('CONFLICT', 'exact predecessor required');
    }
    if (!riskTransitionAllowed(latest.state, parsed.state)) {
      throw new ForgeOpsError(
        'BAD_REQUEST',
        `illegal risk state transition from ${latest.state} to ${parsed.state}`,
      );
    }

    await this.store.appendRevision({
      organizationId: principal.organizationId,
      riskId,
      expectedRevisionNumber: parsed.expectedRevisionNumber,
      predecessorRevisionId: parsed.predecessorRevisionId,
      recordedByPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      title: parsed.title,
      description: parsed.description,
      cause: parsed.cause,
      event: parsed.event,
      consequence: parsed.consequence,
      likelihood: parsed.likelihood,
      severity: parsed.severity,
      detectability: parsed.detectability ?? null,
      mitigationOwnerPersonId: parsed.mitigationOwnerPersonId,
      mitigationPlan: parsed.mitigationPlan,
      residualLikelihood: parsed.residualLikelihood ?? null,
      residualSeverity: parsed.residualSeverity ?? null,
      reviewDate: new Date(parsed.reviewDate),
      state: parsed.state,
      rationale: parsed.rationale,
    });

    const detail = await this.loadDetail(principal, riskId);
    if (!detail) throw new ForgeOpsError('NOT_FOUND', 'risk not found after revision');
    return detail;
  }

  async listByProject(
    principal: AuthenticatedPrincipal,
    projectId: string,
    state?: 'OPEN' | 'MITIGATING' | 'ACCEPTED' | 'CLOSED',
  ): Promise<Risk[]> {
    this.authorize(principal, 'risk.read');
    await this.programs.assertProjectInOrganization(principal.organizationId, projectId);
    return this.store.listByProject(principal.organizationId, projectId, state);
  }

  async getDetail(principal: AuthenticatedPrincipal, riskId: string): Promise<RiskDetail> {
    this.authorize(principal, 'risk.read');
    const detail = await this.loadDetail(principal, riskId);
    if (!detail) throw new ForgeOpsError('NOT_FOUND', 'risk not found');
    return detail;
  }

  async resolvePinnedRevision(
    principal: AuthenticatedPrincipal,
    riskId: string,
    revisionId: string,
  ): Promise<{ risk: Risk; revision: RiskRevision } | null> {
    this.authorize(principal, 'risk.read');
    const loaded = await this.store.load(principal.organizationId, riskId);
    if (!loaded) return null;
    const revision = loaded.revisions.find((candidate) => candidate.id === revisionId);
    return revision ? { risk: loaded.risk, revision } : null;
  }

  private async loadDetail(
    principal: AuthenticatedPrincipal,
    riskId: string,
  ): Promise<RiskDetail | null> {
    const loaded = await this.store.load(principal.organizationId, riskId);
    if (!loaded) return null;

    const latest = loaded.revisions.at(-1);
    if (!latest) {
      throw new ForgeOpsError('INTERNAL', 'The risk has no revision history.');
    }

    const relationships = await this.relationships.list(principal);
    const active = relationships.filter((relationship) => relationship.effectiveState === 'ACTIVE');
    return RiskDetailSchema.parse({
      risk: loaded.risk,
      latestRevision: latest,
      revisions: loaded.revisions,
      affectedLinks: active.filter(
        (relationship) =>
          relationship.type === 'AFFECTS' &&
          relationship.source.objectType === 'Risk' &&
          relationship.source.objectId === riskId,
      ),
      mitigationLinks: active.filter(
        (relationship) =>
          relationship.type === 'MITIGATES' &&
          relationship.target.objectType === 'Risk' &&
          relationship.target.objectId === riskId,
      ),
      evidenceLinks: active.filter(
        (relationship) =>
          relationship.type === 'EVIDENCE_FOR' &&
          relationship.target.objectType === 'Risk' &&
          relationship.target.objectId === riskId,
      ),
    });
  }
}
