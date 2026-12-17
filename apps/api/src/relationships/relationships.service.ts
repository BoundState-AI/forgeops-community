// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import type { PolicyAction } from '@forgeops/policy';
import { PolicyService } from '../policy/policy.service';
import { ForgeOpsError } from '../common/http/forgeops-error';
import {
  RELATIONSHIP_TYPES,
  OPERATIONAL_ANALYSIS_SCAN_CAP,
  TRACE_LIMITS,
  RelationshipCreateRequestSchema,
  RelationshipRetireRequestSchema,
  type AuthenticatedPrincipal,
  type Relationship,
  type RelationshipCreateRequest,
  type RelationshipListItem,
  type RelationshipRetireRequest,
  type RelationshipStateEvent,
  type RelationshipEndpoint,
  type RelationshipSuggestionEdit,
  type RelationshipTypeKey,
  type EndpointRevisionRef,
  type ValidatedRelationshipSuggestionProposal,
  pinRequired,
} from '@forgeops/shared';
import { RELATIONSHIPS_STORE, type RelationshipsStore } from './relationships.store';

function isValidRevisionKindForType(
  rev: EndpointRevisionRef | null | undefined,
  objectType: string,
): boolean {
  if (!rev) return true;
  if (objectType === 'Document' && rev.kind === 'DOCUMENT_REVISION') return true;
  if (objectType === 'WorkItem' && rev.kind === 'WORK_ITEM_VERSION') return true;
  if (objectType === 'EvidenceBundle' && rev.kind === 'EVIDENCE_BUNDLE_REV') return true;
  if (objectType === 'Decision' && rev.kind === 'DECISION_REVISION') return true;
  if (objectType === 'Risk' && rev.kind === 'RISK_REVISION') return true;
  if (objectType === 'ConfigurationBaseline' && rev.kind === 'CONFIGURATION_BASELINE') {
    return true;
  }
  return false;
}

function endpointExistsCheckAllowed(objectType: string): boolean {
  // Closed set per plan. Existence is enforced at store/DB for tenant match.
  // M2.5 extends with Decision and Risk (tenant + existence + revision ownership via store/DB triggers).
  // MES3 extends with an exact TravelerRevision -> ConfigurationBaseline pair.
  return [
    'SourceRequirement',
    'WorkItem',
    'Document',
    'EvidenceRecord',
    'EvidenceBundle',
    'Person',
    'Project',
    'Decision',
    'Risk',
    'TravelerRevision',
    'ConfigurationBaseline',
  ].includes(objectType);
}

@Injectable()
export class RelationshipsService {
  constructor(
    @Inject(RELATIONSHIPS_STORE) private readonly store: RelationshipsStore,
    @Inject(PolicyService) private readonly policy: PolicyService,
  ) {}

  private authorize(principal: AuthenticatedPrincipal, action: PolicyAction): void {
    const res = this.policy.decide({
      principal: {
        organizationId: principal.organizationId,
        personId: principal.personId,
        roleKeys: principal.roleKeys,
      },
      action,
      resource: { organizationId: principal.organizationId },
    });
    if (res.effect !== 'ALLOW') {
      throw new ForgeOpsError('FORBIDDEN', res.reason ?? 'forbidden');
    }
  }

  private validateEndpoint(
    ep: RelationshipEndpoint,
    side: 'source' | 'target',
    type: RelationshipTypeKey,
  ): void {
    if (!endpointExistsCheckAllowed(ep.objectType)) {
      throw new ForgeOpsError('BAD_REQUEST', `disallowed endpoint objectType: ${ep.objectType}`);
    }
    // Revision kind must match declared objectType
    if (ep.revision && !isValidRevisionKindForType(ep.revision, ep.objectType)) {
      throw new ForgeOpsError(
        'BAD_REQUEST',
        `revision kind does not match objectType ${ep.objectType}`,
      );
    }
    if (
      ep.objectType === 'ConfigurationBaseline' &&
      ep.revision?.kind === 'CONFIGURATION_BASELINE' &&
      ep.revision.baselineId !== ep.objectId
    ) {
      throw new ForgeOpsError(
        'BAD_REQUEST',
        'ConfigurationBaseline pin must name the exact target baseline row.',
      );
    }
    // Registry pin rules (side-aware)
    const needs = pinRequired(type, ep.objectType, side);
    if (needs && !ep.revision) {
      throw new ForgeOpsError(
        'BAD_REQUEST',
        `pinned revision required for ${ep.objectType} on ${side}`,
      );
    }
  }

  private validatePair(
    type: RelationshipTypeKey,
    source: RelationshipEndpoint,
    target: RelationshipEndpoint,
  ): void {
    const def = RELATIONSHIP_TYPES.find((t) => t.key === type);
    if (!def) throw new ForgeOpsError('BAD_REQUEST', 'unknown relationship type');

    const srcOk = (def.allowedSources as readonly string[]).includes(source.objectType);
    const tgtOk = (def.allowedTargets as readonly string[]).includes(target.objectType);
    if (!srcOk || !tgtOk) {
      throw new ForgeOpsError(
        'BAD_REQUEST',
        `disallowed endpoint pair for ${type}: ${source.objectType} -> ${target.objectType}`,
      );
    }
    if (type === 'DERIVES_FROM') {
      const isMes3Pair =
        source.objectType === 'TravelerRevision' && target.objectType === 'ConfigurationBaseline';
      const isLegacyPair =
        source.objectType === 'SourceRequirement' &&
        (target.objectType === 'Document' || target.objectType === 'SourceRequirement');
      if (!isMes3Pair && !isLegacyPair) {
        throw new ForgeOpsError(
          'BAD_REQUEST',
          `disallowed endpoint pair for DERIVES_FROM: ${source.objectType} -> ${target.objectType}`,
        );
      }
    }
  }

  async create(
    principal: AuthenticatedPrincipal,
    req: RelationshipCreateRequest,
  ): Promise<Relationship> {
    this.authorize(principal, 'relationship.create');
    const parsed = RelationshipCreateRequestSchema.parse(req);
    return this.createAuthorizedEdge(principal, parsed);
  }

  async createFromValidatedAiSuggestion(
    principal: AuthenticatedPrincipal,
    proposal: ValidatedRelationshipSuggestionProposal,
    editedPayload?: RelationshipSuggestionEdit,
  ): Promise<Relationship> {
    this.authorize(principal, 'relationship.create');
    if (proposal.organizationId !== principal.organizationId) {
      throw new ForgeOpsError('NOT_FOUND', 'The relationship proposal was not found.');
    }
    const payload = {
      ...proposal.payload,
      rationale: editedPayload?.rationale ?? proposal.payload.rationale,
      confidence:
        editedPayload && 'confidence' in editedPayload
          ? (editedPayload.confidence ?? null)
          : proposal.payload.confidence,
    };
    return this.createAuthorizedEdge(
      principal,
      {
        type: payload.relationshipType,
        source: payload.source,
        target: payload.target,
        confidence: payload.confidence,
        sourceRationale: payload.rationale,
      },
      {
        originatingAiExecutionRecordId: proposal.aiExecutionRecordId,
        originatingAiProposalId: proposal.proposalId,
      },
    );
  }

  private async createAuthorizedEdge(
    principal: AuthenticatedPrincipal,
    req: RelationshipCreateRequest,
    provenance?: {
      originatingAiExecutionRecordId: string;
      originatingAiProposalId: string;
    },
  ): Promise<Relationship> {
    let type = req.type;
    let source: RelationshipEndpoint = { ...req.source };
    let target: RelationshipEndpoint = { ...req.target };

    // BLOCKED_BY normalization to canonical BLOCKS (swapped)
    if (type === 'BLOCKED_BY') {
      type = 'BLOCKS';
      const tmp = source;
      source = target;
      target = tmp;
    }

    const def = RELATIONSHIP_TYPES.find((t) => t.key === type);
    if (!def) throw new ForgeOpsError('BAD_REQUEST', 'unknown relationship type');

    // Full validation per plan
    this.validateEndpoint(source, 'source', type);
    this.validateEndpoint(target, 'target', type);
    this.validatePair(type, source, target);

    // Store owns the tx and writes core + ACTIVE state event + audit atomically.
    return this.store.create({
      organizationId: principal.organizationId,
      type,
      source: {
        objectType: source.objectType,
        objectId: source.objectId,
        revision: source.revision,
      },
      target: {
        objectType: target.objectType,
        objectId: target.objectId,
        revision: target.revision,
      },
      createdByPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      validFrom: req.validFrom ? new Date(req.validFrom) : new Date(),
      validTo: req.validTo ? new Date(req.validTo) : null,
      confidence: req.confidence ?? null,
      sourceRationale: req.sourceRationale ?? null,
      originatingAiExecutionRecordId: provenance?.originatingAiExecutionRecordId ?? null,
      originatingAiProposalId: provenance?.originatingAiProposalId ?? null,
    });
  }

  async list(principal: AuthenticatedPrincipal): Promise<RelationshipListItem[]> {
    this.authorize(principal, 'relationship.read');
    const canonical = await this.store.list(principal.organizationId);
    return this.projectInverseRelationships(canonical);
  }

  async listForEndpoints(
    principal: AuthenticatedPrincipal,
    endpointIds: readonly string[],
  ): Promise<RelationshipListItem[]> {
    this.authorize(principal, 'relationship.read');
    const distinctEndpointIds = [...new Set(endpointIds)];
    if (distinctEndpointIds.length > TRACE_LIMITS.MAX_BULK_ENDPOINTS) {
      throw new ForgeOpsError(
        'TRACE_LIMIT_EXCEEDED',
        `Relationship bulk reads accept at most ${TRACE_LIMITS.MAX_BULK_ENDPOINTS} endpoint IDs.`,
      );
    }
    if (distinctEndpointIds.length === 0) return [];
    const canonical = await this.store.list(principal.organizationId, {
      endpointIds: distinctEndpointIds,
    });
    return this.projectInverseRelationships(canonical);
  }

  async listForOperationalAnalysis(
    principal: AuthenticatedPrincipal,
    workItemIds: readonly string[],
  ): Promise<{ items: RelationshipListItem[]; scanTruncated: boolean }> {
    this.authorize(principal, 'relationship.read');
    const endpointIds = [...new Set(workItemIds)];
    if (endpointIds.length > OPERATIONAL_ANALYSIS_SCAN_CAP) {
      throw new ForgeOpsError(
        'TRACE_LIMIT_EXCEEDED',
        'The operational relationship scan is too large.',
      );
    }
    const rows = await this.store.list(principal.organizationId, {
      endpointIds,
      types: ['BLOCKS', 'DEPENDS_ON', 'EVIDENCE_FOR'],
      limit: OPERATIONAL_ANALYSIS_SCAN_CAP + 1,
    });
    return {
      items: rows.slice(0, OPERATIONAL_ANALYSIS_SCAN_CAP),
      scanTruncated: rows.length > OPERATIONAL_ANALYSIS_SCAN_CAP,
    };
  }

  private projectInverseRelationships(canonical: RelationshipListItem[]): RelationshipListItem[] {
    const projected: RelationshipListItem[] = [];
    for (const c of canonical) {
      projected.push(c);
      const def = RELATIONSHIP_TYPES.find((t) => t.key === c.type);
      if (def && def.inverseKey && c.type !== def.inverseKey) {
        const inv: RelationshipListItem = {
          ...c,
          type: def.inverseKey,
          source: c.target,
          target: c.source,
          effectiveState: c.effectiveState,
        };
        projected.push(inv);
      }
    }
    return projected;
  }

  async retire(
    principal: AuthenticatedPrincipal,
    relationshipId: string,
    req: RelationshipRetireRequest,
  ): Promise<RelationshipStateEvent> {
    this.authorize(principal, 'relationship.retire');
    const parsed = RelationshipRetireRequestSchema.parse(req);
    const existing = await this.store.findById(principal.organizationId, relationshipId);
    if (!existing) throw new ForgeOpsError('NOT_FOUND', 'relationship not found');

    // Store performs retire (rejects already-retired) + audit in same tx.
    const evt = await this.store.retire({
      organizationId: principal.organizationId,
      relationshipId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      rationale: parsed.rationale,
      effectiveAt: new Date(),
    });
    if (!evt) {
      throw new ForgeOpsError('CONFLICT', 'The relationship is already retired.');
    }
    return evt;
  }

  async endpointPinIsCurrent(
    organizationId: string,
    endpoint: RelationshipEndpoint,
  ): Promise<boolean> {
    if (!endpoint.revision) return true;
    const delta = await this.store.computePinDelta({
      organizationId,
      objectType: endpoint.objectType,
      objectId: endpoint.objectId,
      storedRevision: endpoint.revision,
    });
    return delta === null;
  }
}
