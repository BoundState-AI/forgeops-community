// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import {
  RETRIEVAL_AUTHORIZED_DATA_DISCLAIMER,
  RetrievalCitationSchema,
  RetrievalRequestSchema,
  RetrievalResultSchema,
  type AuthenticatedPrincipal,
  type RetrievalAvailability,
  type RetrievalCitation,
  type RetrievalRecordKind,
  type RetrievalRequest,
  type RetrievalResult,
} from '@forgeops/shared';

import { PolicyService } from '../policy/policy.service';
import { AI_CITATION_RESOLVER, actionFor, type AiCitationResolver } from './ai-citation.resolver';
import {
  AI_RETRIEVAL_RANKER,
  type AiRetrievalRanker,
  type RankedRetrievalItem,
} from './ai-retrieval.ranker';
import {
  AI_RETRIEVAL_STORE,
  type AiRetrievalStore,
  type RetrievalAuthorizedCandidate,
  type RetrievalCandidateRef,
} from './ai-retrieval.store';

const ALL_RETRIEVAL_KINDS: readonly RetrievalRecordKind[] = [
  'WORK_ITEM',
  'SOURCE_REQUIREMENT',
  'NARRATIVE_DOCUMENT',
];
const MAX_CANDIDATES_PER_KIND = 200;
const MAX_RANKED_ITEMS = 200;

export const AI_RETRIEVAL_SERVICE = Symbol('AI_RETRIEVAL_SERVICE');
export const RETRIEVAL_CONFIG = Symbol('RETRIEVAL_CONFIG');

export interface RetrievalConfig {
  enabled: boolean;
  controlledDataAdmitted: boolean;
}

export const DEFAULT_RETRIEVAL_CONFIG: RetrievalConfig = {
  enabled: false,
  controlledDataAdmitted: false,
};

export function retrievalConfigFromEnvironment(
  environment: NodeJS.ProcessEnv = process.env,
): RetrievalConfig {
  return {
    enabled: environment['FORGEOPS_RETRIEVAL_ENABLED']?.trim().toLowerCase() === 'true',
    controlledDataAdmitted: false,
  };
}

@Injectable()
export class AiRetrievalService {
  constructor(
    @Inject(AI_RETRIEVAL_STORE) private readonly store: AiRetrievalStore,
    @Inject(AI_RETRIEVAL_RANKER) private readonly ranker: AiRetrievalRanker,
    @Inject(AI_CITATION_RESOLVER) private readonly citationResolver: AiCitationResolver,
    @Inject(PolicyService) private readonly policy: PolicyService,
    @Inject(RETRIEVAL_CONFIG) private readonly config: RetrievalConfig,
  ) {}

  async retrieve(principal: AuthenticatedPrincipal, rawRequest: unknown): Promise<RetrievalResult> {
    const parsed = RetrievalRequestSchema.safeParse(rawRequest);
    if (!parsed.success) {
      return emptyResult(principal.organizationId, defaultRequestWindow(), 'REBUILDING');
    }

    const request = parsed.data;
    if (!this.config.enabled) {
      return emptyResult(principal.organizationId, request, 'REBUILDING');
    }

    const admission = this.policy.decide({
      principal,
      action: 'search.read',
      resource: { organizationId: principal.organizationId },
    });
    if (admission.effect !== 'ALLOW') {
      return emptyResult(
        principal.organizationId,
        request,
        admission.reason === 'policy-service-unavailable' ? 'REBUILDING' : 'READY',
      );
    }

    const authorizedKinds = this.filterAuthorizedKinds(
      principal,
      request.kinds ?? ALL_RETRIEVAL_KINDS,
    );
    if (!authorizedKinds) {
      return emptyResult(principal.organizationId, request, 'REBUILDING');
    }
    if (authorizedKinds.length === 0) {
      return emptyResult(principal.organizationId, request, 'READY');
    }

    const catalog = await this.readCatalog(principal, request, authorizedKinds);
    if (!catalog || catalog.availability !== 'READY') {
      return emptyResult(principal.organizationId, request, 'REBUILDING');
    }

    const admitted = this.filterAuthorizedRefs(principal, catalog.refs);
    if (!admitted) {
      return emptyResult(principal.organizationId, request, 'REBUILDING');
    }
    if (admitted.length === 0) {
      return emptyResult(principal.organizationId, request, 'READY');
    }

    const fetched = await this.fetchAuthorized(
      principal.organizationId,
      catalog.permissionVersion,
      admitted,
    );
    if (!fetched) {
      return emptyResult(principal.organizationId, request, 'REBUILDING');
    }

    const ranked = await this.rank(request.q, fetched, request.workAssignment === 'CALLER');
    if (!ranked || !rankedItemsAreDerivedFrom(ranked, fetched)) {
      return emptyResult(principal.organizationId, request, 'REBUILDING');
    }

    const page = ranked.slice(request.offset, request.offset + request.limit);
    const citations = page.map(toCitation);
    if (!(await this.citationsRemainOpenable(principal, citations))) {
      return emptyResult(principal.organizationId, request, 'REBUILDING');
    }

    return RetrievalResultSchema.parse({
      organizationId: principal.organizationId,
      items: page,
      citations,
      total: ranked.length,
      limit: request.limit,
      offset: request.offset,
      hasMore: request.offset + page.length < ranked.length,
      availability: 'READY',
      disclaimer: RETRIEVAL_AUTHORIZED_DATA_DISCLAIMER,
    });
  }

  private filterAuthorizedKinds(
    principal: AuthenticatedPrincipal,
    kinds: readonly RetrievalRecordKind[],
  ): RetrievalRecordKind[] | null {
    const authorized: RetrievalRecordKind[] = [];

    for (const kind of kinds) {
      const decision = this.policy.decide({
        principal,
        action: actionFor(kind),
        resource: { organizationId: principal.organizationId },
      });
      if (decision.effect === 'ALLOW') {
        authorized.push(kind);
      } else if (decision.reason === 'policy-service-unavailable') {
        return null;
      }
    }

    return [...new Set(authorized)];
  }

  private async readCatalog(
    principal: AuthenticatedPrincipal,
    request: RetrievalRequest,
    authorizedKinds: readonly RetrievalRecordKind[],
  ) {
    try {
      const catalog = await this.store.listCandidateRefs({
        organizationId: principal.organizationId,
        kinds: authorizedKinds,
        scope: request.scope,
        candidateLimit: MAX_CANDIDATES_PER_KIND,
        includeControlled: this.config.controlledDataAdmitted,
        ...(request.workAssignment === 'CALLER'
          ? { workAssigneePersonId: principal.personId }
          : {}),
      });
      const allowedKinds = new Set(authorizedKinds);
      const valid = catalog.refs.every(
        (ref) =>
          ref.organizationId === principal.organizationId &&
          ref.permissionVersion === catalog.permissionVersion &&
          allowedKinds.has(ref.recordKind),
      );
      return valid ? catalog : null;
    } catch {
      return null;
    }
  }

  private filterAuthorizedRefs(
    principal: AuthenticatedPrincipal,
    refs: readonly RetrievalCandidateRef[],
  ): RetrievalCandidateRef[] | null {
    const authorized: RetrievalCandidateRef[] = [];
    const seen = new Set<string>();

    for (const ref of refs) {
      const key = refKey(ref);
      if (seen.has(key)) {
        return null;
      }
      seen.add(key);

      if (!this.config.controlledDataAdmitted && ref.securityClassification !== 'UNCONTROLLED') {
        continue;
      }

      const decision = this.policy.decide({
        principal,
        action: actionFor(ref.recordKind),
        resource: { organizationId: principal.organizationId },
      });
      if (decision.effect === 'ALLOW') {
        authorized.push(ref);
      } else if (decision.reason === 'policy-service-unavailable') {
        return null;
      }
    }

    return authorized;
  }

  private async fetchAuthorized(
    organizationId: string,
    permissionVersion: number,
    refs: readonly RetrievalCandidateRef[],
  ): Promise<RetrievalAuthorizedCandidate[] | null> {
    try {
      const batch = await this.store.fetchAuthorized({ organizationId, permissionVersion, refs });
      if (batch.availability !== 'READY') {
        return null;
      }
      const expected = new Set(refs.map(refKey));
      const actual = new Set(batch.candidates.map(candidateKey));
      if (expected.size !== actual.size || [...expected].some((key) => !actual.has(key))) {
        return null;
      }
      if (batch.candidates.some((candidate) => candidate.organizationId !== organizationId)) {
        return null;
      }
      return batch.candidates;
    } catch {
      return null;
    }
  }

  private async rank(
    query: string,
    candidates: readonly RetrievalAuthorizedCandidate[],
    matchAll: boolean,
  ): Promise<RankedRetrievalItem[] | null> {
    try {
      return await this.ranker.rank({
        query,
        candidates,
        limit: MAX_RANKED_ITEMS,
        matchAll,
      });
    } catch {
      return null;
    }
  }

  private async citationsRemainOpenable(
    principal: AuthenticatedPrincipal,
    citations: readonly RetrievalCitation[],
  ): Promise<boolean> {
    try {
      for (const citation of citations) {
        if (!RetrievalCitationSchema.safeParse(citation).success) {
          return false;
        }
        if ((await this.citationResolver.resolveAndCheck(principal, citation)) !== 'AUTHORIZED') {
          return false;
        }
      }
      return true;
    } catch {
      return false;
    }
  }
}

function defaultRequestWindow(): Pick<RetrievalRequest, 'limit' | 'offset'> {
  return { limit: 25, offset: 0 };
}

function emptyResult(
  organizationId: string,
  request: Pick<RetrievalRequest, 'limit' | 'offset'>,
  availability: RetrievalAvailability,
): RetrievalResult {
  return RetrievalResultSchema.parse({
    organizationId,
    items: [],
    citations: [],
    total: 0,
    limit: request.limit,
    offset: request.offset,
    hasMore: false,
    availability,
    disclaimer: RETRIEVAL_AUTHORIZED_DATA_DISCLAIMER,
  });
}

function refKey(
  ref: Pick<RetrievalCandidateRef, 'recordKind' | 'recordId' | 'revisionId'>,
): string {
  return `${ref.recordKind}:${ref.recordId}:${ref.revisionId}`;
}

function candidateKey(
  candidate: Pick<RetrievalAuthorizedCandidate, 'recordKind' | 'recordId' | 'revisionId'>,
): string {
  return `${candidate.recordKind}:${candidate.recordId}:${candidate.revisionId}`;
}

function rankedItemsAreDerivedFrom(
  ranked: readonly RankedRetrievalItem[],
  candidates: readonly RetrievalAuthorizedCandidate[],
): boolean {
  const candidatesByKey = new Map(
    candidates.map((candidate) => [candidateKey(candidate), candidate]),
  );
  const seen = new Set<string>();

  return ranked.every((item) => {
    const key = candidateKey(item);
    const candidate = candidatesByKey.get(key);
    if (!candidate || seen.has(key)) {
      return false;
    }
    seen.add(key);
    return (
      item.displayId === candidate.displayId &&
      item.title === candidate.title &&
      (candidate.text.includes(item.snippet) || item.snippet === 'Authorized record')
    );
  });
}

function toCitation(item: RankedRetrievalItem): RetrievalCitation {
  return {
    recordKind: item.recordKind,
    recordId: item.recordId,
    revisionId: item.revisionId,
  };
}
