// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { AuthenticatedPrincipal, RetrievalCitation } from '@forgeops/shared';
import { evaluatePolicy } from '@forgeops/policy';
import { describe, expect, it, vi } from 'vitest';

import { PolicyService } from '../policy/policy.service';
import type { AiCitationResolver } from './ai-citation.resolver';
import { DeterministicAiRetrievalRanker, type AiRetrievalRanker } from './ai-retrieval.ranker';
import {
  AiRetrievalService,
  retrievalConfigFromEnvironment,
  type RetrievalConfig,
} from './ai-retrieval.service';
import type {
  AiRetrievalStore,
  RetrievalAuthorizedCandidate,
  RetrievalCandidateRef,
  RetrievalCatalog,
} from './ai-retrieval.store';

const ORGANIZATION_ID = '0190f000-0000-7000-8000-000000000001';
const PERSON_ID = '0190f000-0000-7000-8000-000000000002';
const SESSION_ID = '0190f000-0000-7000-8000-000000000003';
const WORK_ID = '0190f000-0000-7000-8000-000000000004';
const WORK_REVISION_ID = '0190f000-0000-7000-8000-000000000005';
const NARRATIVE_ID = '0190f000-0000-7000-8000-000000000006';
const NARRATIVE_REVISION_ID = '0190f000-0000-7000-8000-000000000007';
const SECOND_WORK_ID = '0190f000-0000-7000-8000-000000000008';
const SECOND_WORK_REVISION_ID = '0190f000-0000-7000-8000-000000000009';

const workRef: RetrievalCandidateRef = {
  recordKind: 'WORK_ITEM',
  recordId: WORK_ID,
  revisionId: WORK_REVISION_ID,
  revisionVersion: 2,
  organizationId: ORGANIZATION_ID,
  permissionVersion: 4,
  securityClassification: 'UNCONTROLLED',
  sourceVersion: '2:2026-08-16T00:00:00.000Z',
};

const narrativeRef: RetrievalCandidateRef = {
  recordKind: 'NARRATIVE_DOCUMENT',
  recordId: NARRATIVE_ID,
  revisionId: NARRATIVE_REVISION_ID,
  revisionVersion: 1,
  organizationId: ORGANIZATION_ID,
  permissionVersion: 4,
  securityClassification: 'UNCONTROLLED',
  sourceVersion: '1:2026-08-16T00:00:00.000Z',
};

const workCandidate: RetrievalAuthorizedCandidate = {
  recordKind: 'WORK_ITEM',
  recordId: WORK_ID,
  revisionId: WORK_REVISION_ID,
  organizationId: ORGANIZATION_ID,
  displayId: 'WORK-000001',
  title: 'Synthetic assembly evidence',
  text: 'The fictional assembly has routine evidence.',
};

const narrativeCandidate: RetrievalAuthorizedCandidate = {
  recordKind: 'NARRATIVE_DOCUMENT',
  recordId: NARRATIVE_ID,
  revisionId: NARRATIVE_REVISION_ID,
  organizationId: ORGANIZATION_ID,
  displayId: 'IMPLEMENTATION_GUIDE v1',
  title: 'Synthetic restricted narrative',
  text: 'The compartmented phrase exists only in this restricted narrative.',
};

function principal(roleKeys: AuthenticatedPrincipal['roleKeys'] = []): AuthenticatedPrincipal {
  return {
    organizationId: ORGANIZATION_ID,
    personId: PERSON_ID,
    sessionId: SESSION_ID,
    displayName: 'Synthetic Viewer',
    email: 'viewer@synthetic.invalid',
    roleKeys,
    expiresAt: '2030-01-01T00:00:00.000Z',
  };
}

class MemoryRetrievalStore implements AiRetrievalStore {
  readonly fetchedRefs: RetrievalCandidateRef[][] = [];
  readonly listedKinds: string[][] = [];
  readonly listedWorkAssignees: Array<string | undefined> = [];

  constructor(
    readonly catalog: RetrievalCatalog,
    private readonly candidates: readonly RetrievalAuthorizedCandidate[],
  ) {}

  async listCandidateRefs(params: {
    kinds: readonly RetrievalCandidateRef['recordKind'][];
    workAssigneePersonId?: string;
  }): Promise<RetrievalCatalog> {
    this.listedKinds.push([...params.kinds]);
    this.listedWorkAssignees.push(params.workAssigneePersonId);
    const kinds = new Set(params.kinds);
    return { ...this.catalog, refs: this.catalog.refs.filter((ref) => kinds.has(ref.recordKind)) };
  }

  async fetchAuthorized(params: {
    refs: readonly RetrievalCandidateRef[];
  }): Promise<{ availability: 'READY'; candidates: RetrievalAuthorizedCandidate[] }> {
    this.fetchedRefs.push([...params.refs]);
    const keys = new Set(params.refs.map(keyOf));
    return {
      availability: 'READY',
      candidates: this.candidates.filter((candidate) => keys.has(keyOf(candidate))),
    };
  }
}

class MemoryCitationResolver implements AiCitationResolver {
  readonly citations: RetrievalCitation[] = [];
  resolution: Awaited<ReturnType<AiCitationResolver['resolveAndCheck']>> = 'AUTHORIZED';

  async resolveAndCheck(
    _principal: AuthenticatedPrincipal,
    citation: RetrievalCitation,
  ): Promise<Awaited<ReturnType<AiCitationResolver['resolveAndCheck']>>> {
    this.citations.push(citation);
    return this.resolution;
  }
}

const enabledConfig: RetrievalConfig = { enabled: true, controlledDataAdmitted: false };

function service(
  store: AiRetrievalStore,
  resolver: AiCitationResolver = new MemoryCitationResolver(),
  ranker: AiRetrievalRanker = new DeterministicAiRetrievalRanker(),
  config: RetrievalConfig = enabledConfig,
  policy: PolicyService = new PolicyService(evaluatePolicy),
): AiRetrievalService {
  return new AiRetrievalService(store, ranker, resolver, policy, config);
}

function readyCatalog(refs: RetrievalCandidateRef[]): RetrievalCatalog {
  return { availability: 'READY', permissionVersion: 4, refs };
}

function keyOf(value: { recordKind: string; recordId: string; revisionId: string }): string {
  return `${value.recordKind}:${value.recordId}:${value.revisionId}`;
}

describe('AiRetrievalService', () => {
  it('filters role-denied references before content fetch and ranking', async () => {
    const store = new MemoryRetrievalStore(readyCatalog([workRef, narrativeRef]), [
      workCandidate,
      narrativeCandidate,
    ]);
    const result = await service(store).retrieve(principal(), { q: 'compartmented phrase' });

    expect(result).toMatchObject({ availability: 'READY', items: [], citations: [], total: 0 });
    expect(store.listedKinds).toEqual([['WORK_ITEM', 'SOURCE_REQUIREMENT']]);
    expect(store.fetchedRefs).toEqual([[workRef]]);
  });

  it('emits only revision-pinned citations revalidated for the same principal', async () => {
    const resolver = new MemoryCitationResolver();
    const store = new MemoryRetrievalStore(readyCatalog([workRef, narrativeRef]), [
      workCandidate,
      narrativeCandidate,
    ]);
    const result = await service(store, resolver).retrieve(principal(['ENGINEER']), {
      q: 'compartmented phrase',
    });

    expect(result.items).toHaveLength(1);
    expect(result.citations).toEqual([
      {
        recordKind: 'NARRATIVE_DOCUMENT',
        recordId: NARRATIVE_ID,
        revisionId: NARRATIVE_REVISION_ID,
      },
    ]);
    expect(resolver.citations).toEqual(result.citations);
  });

  it('silently excludes controlled candidates before content fetch', async () => {
    const controlledRef = { ...workRef, securityClassification: 'SYNTHETIC-CONTROLLED' };
    const store = new MemoryRetrievalStore(readyCatalog([controlledRef]), [workCandidate]);

    await expect(
      service(store).retrieve(principal(), { q: 'assembly evidence' }),
    ).resolves.toMatchObject({ availability: 'READY', items: [], total: 0 });
    expect(store.fetchedRefs).toEqual([]);
  });

  it('returns rebuilding without data access while the kill switch is closed', async () => {
    const store = new MemoryRetrievalStore(readyCatalog([workRef]), [workCandidate]);
    const result = await service(store, undefined, undefined, {
      enabled: false,
      controlledDataAdmitted: false,
    }).retrieve(principal(), { q: 'assembly' });

    expect(result.availability).toBe('REBUILDING');
    expect(store.fetchedRefs).toEqual([]);
  });

  it('fails closed on catalog or policy uncertainty', async () => {
    const rebuildingStore = new MemoryRetrievalStore(
      { availability: 'REBUILDING', permissionVersion: 4, refs: [] },
      [],
    );
    const unavailablePolicy = {
      decide: vi.fn().mockReturnValue({ effect: 'DENY', reason: 'policy-service-unavailable' }),
    } as unknown as PolicyService;

    await expect(
      service(rebuildingStore).retrieve(principal(), { q: 'assembly' }),
    ).resolves.toMatchObject({ availability: 'REBUILDING', items: [] });
    await expect(
      service(
        new MemoryRetrievalStore(readyCatalog([workRef]), [workCandidate]),
        undefined,
        undefined,
        enabledConfig,
        unavailablePolicy,
      ).retrieve(principal(), { q: 'assembly' }),
    ).resolves.toMatchObject({ availability: 'REBUILDING', items: [] });
  });

  it('fails the whole retrieval closed when ranking expands or alters authorized content', async () => {
    const ranker: AiRetrievalRanker = {
      rank: vi.fn().mockResolvedValue([
        {
          recordKind: 'WORK_ITEM',
          recordId: WORK_ID,
          revisionId: NARRATIVE_REVISION_ID,
          displayId: 'WORK-000001',
          title: 'Synthetic assembly evidence',
          snippet: 'invented content',
          rank: 1,
        },
      ]),
    };
    const result = await service(
      new MemoryRetrievalStore(readyCatalog([workRef]), [workCandidate]),
      undefined,
      ranker,
    ).retrieve(principal(), { q: 'assembly' });

    expect(result).toMatchObject({ availability: 'REBUILDING', items: [], citations: [] });
  });

  it('fails the whole retrieval closed when a citation becomes stale', async () => {
    const resolver = new MemoryCitationResolver();
    resolver.resolution = 'STALE';
    const result = await service(
      new MemoryRetrievalStore(readyCatalog([workRef]), [workCandidate]),
      resolver,
    ).retrieve(principal(), { q: 'assembly' });

    expect(result).toMatchObject({ availability: 'REBUILDING', items: [], citations: [] });
  });

  it('defaults the deployment kill switch to deny', () => {
    expect(retrievalConfigFromEnvironment({})).toEqual({
      enabled: false,
      controlledDataAdmitted: false,
    });
    expect(retrievalConfigFromEnvironment({ FORGEOPS_RETRIEVAL_ENABLED: 'TRUE' })).toEqual({
      enabled: true,
      controlledDataAdmitted: false,
    });
  });

  it('rejects malformed requests before policy or catalog access', async () => {
    const store = new MemoryRetrievalStore(readyCatalog([workRef]), [workCandidate]);

    await expect(service(store).retrieve(principal(), { q: '' })).resolves.toMatchObject({
      availability: 'REBUILDING',
      limit: 25,
      offset: 0,
      items: [],
    });
    expect(store.listedKinds).toEqual([]);
  });

  it('does not catalog when every requested kind is denied', async () => {
    const store = new MemoryRetrievalStore(readyCatalog([narrativeRef]), [narrativeCandidate]);

    await expect(
      service(store).retrieve(principal(), {
        q: 'compartmented',
        kinds: ['NARRATIVE_DOCUMENT'],
      }),
    ).resolves.toMatchObject({ availability: 'READY', items: [] });
    expect(store.listedKinds).toEqual([]);
  });

  it('fails closed on duplicated, cross-tenant, or incomplete store output', async () => {
    const duplicateStore = new MemoryRetrievalStore(readyCatalog([workRef, workRef]), [
      workCandidate,
    ]);
    const crossTenantStore = new MemoryRetrievalStore(readyCatalog([workRef]), [
      { ...workCandidate, organizationId: '0190f000-0000-7000-8000-000000000099' },
    ]);
    const incompleteStore = new MemoryRetrievalStore(readyCatalog([workRef]), []);

    for (const store of [duplicateStore, crossTenantStore, incompleteStore]) {
      await expect(service(store).retrieve(principal(), { q: 'assembly' })).resolves.toMatchObject({
        availability: 'REBUILDING',
        items: [],
      });
    }
  });

  it('fails closed when store, ranker, or resolver dependencies throw', async () => {
    const throwingStore = {
      listCandidateRefs: vi.fn().mockRejectedValue(new Error('catalog unavailable')),
      fetchAuthorized: vi.fn(),
    } as unknown as AiRetrievalStore;
    const throwingRanker = {
      rank: vi.fn().mockRejectedValue(new Error('ranker unavailable')),
    } as AiRetrievalRanker;
    const throwingResolver = {
      resolveAndCheck: vi.fn().mockRejectedValue(new Error('resolver unavailable')),
    } as AiCitationResolver;

    await expect(
      service(throwingStore).retrieve(principal(), { q: 'assembly' }),
    ).resolves.toMatchObject({
      availability: 'REBUILDING',
      items: [],
    });
    await expect(
      service(
        new MemoryRetrievalStore(readyCatalog([workRef]), [workCandidate]),
        undefined,
        throwingRanker,
      ).retrieve(principal(), { q: 'assembly' }),
    ).resolves.toMatchObject({ availability: 'REBUILDING', items: [] });
    await expect(
      service(
        new MemoryRetrievalStore(readyCatalog([workRef]), [workCandidate]),
        throwingResolver,
      ).retrieve(principal(), { q: 'assembly' }),
    ).resolves.toMatchObject({ availability: 'REBUILDING', items: [] });
  });

  it('paginates only authorized matches and reports authorized totals', async () => {
    const secondRef: RetrievalCandidateRef = {
      ...workRef,
      recordId: SECOND_WORK_ID,
      revisionId: SECOND_WORK_REVISION_ID,
    };
    const secondCandidate: RetrievalAuthorizedCandidate = {
      ...workCandidate,
      recordId: SECOND_WORK_ID,
      revisionId: SECOND_WORK_REVISION_ID,
      displayId: 'WORK-000002',
      title: 'Synthetic assembly follow-up',
    };
    const result = await service(
      new MemoryRetrievalStore(readyCatalog([workRef, secondRef]), [
        workCandidate,
        secondCandidate,
      ]),
    ).retrieve(principal(), { q: 'assembly', limit: 1 });

    expect(result).toMatchObject({ availability: 'READY', total: 2, limit: 1, hasMore: true });
    expect(result.items).toHaveLength(1);
    expect(result.citations).toHaveLength(1);
  });

  it('prefilters caller-assigned work before content fetch and returns every assigned match', async () => {
    const store = new MemoryRetrievalStore(readyCatalog([workRef]), [workCandidate]);

    const result = await service(store).retrieve(principal(), {
      q: 'What is waiting on me?',
      kinds: ['WORK_ITEM'],
      workAssignment: 'CALLER',
    });

    expect(store.listedWorkAssignees).toEqual([PERSON_ID]);
    expect(store.fetchedRefs).toEqual([[workRef]]);
    expect(result).toMatchObject({ availability: 'READY', total: 1 });
    expect(result.items[0]).toMatchObject({ recordId: WORK_ID, rank: 1 });
  });
});
