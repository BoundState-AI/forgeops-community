// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { AuthenticatedPrincipal, RetrievalCitation } from '@forgeops/shared';
import { describe, expect, it } from 'vitest';

import type { AiCitationResolver } from '../../apps/api/src/ai/ai-citation.resolver';
import { DeterministicAiRetrievalRanker } from '../../apps/api/src/ai/ai-retrieval.ranker';
import { AiRetrievalService } from '../../apps/api/src/ai/ai-retrieval.service';
import type {
  AiRetrievalStore,
  RetrievalAuthorizedCandidate,
  RetrievalCandidateRef,
  RetrievalCatalog,
} from '../../apps/api/src/ai/ai-retrieval.store';
import { runSearchLeakParity } from '../../apps/api/src/search/m32-leak-parity';
import { PolicyService } from '../../apps/api/src/policy/policy.service';
import { evaluatePolicy } from '../../packages/policy/src/policy';

const ORGANIZATION_ID = '0190f000-0000-7000-8000-000000000001';
const PERSON_ID = '0190f000-0000-7000-8000-000000000002';
const SESSION_ID = '0190f000-0000-7000-8000-000000000003';
const WORK_ID = '0190f000-0000-7000-8000-000000000004';
const WORK_REVISION_ID = '0190f000-0000-7000-8000-000000000005';
const RESTRICTED_ID = '0190f000-0000-7000-8000-000000000006';
const RESTRICTED_REVISION_ID = '0190f000-0000-7000-8000-000000000007';
const SECRET_QUERY = 'fictional compartment omega';

const workRef: RetrievalCandidateRef = {
  recordKind: 'WORK_ITEM',
  recordId: WORK_ID,
  revisionId: WORK_REVISION_ID,
  revisionVersion: 1,
  organizationId: ORGANIZATION_ID,
  permissionVersion: 9,
  securityClassification: 'UNCONTROLLED',
  sourceVersion: '1:2026-08-16T00:00:00.000Z',
};
const restrictedRef: RetrievalCandidateRef = {
  recordKind: 'NARRATIVE_DOCUMENT',
  recordId: RESTRICTED_ID,
  revisionId: RESTRICTED_REVISION_ID,
  revisionVersion: 1,
  organizationId: ORGANIZATION_ID,
  permissionVersion: 9,
  securityClassification: 'UNCONTROLLED',
  sourceVersion: '1:2026-08-16T00:00:00.000Z',
};
const workCandidate: RetrievalAuthorizedCandidate = {
  recordKind: 'WORK_ITEM',
  recordId: WORK_ID,
  revisionId: WORK_REVISION_ID,
  organizationId: ORGANIZATION_ID,
  displayId: 'WORK-000001',
  title: 'Routine synthetic record',
  text: 'Routine authorized content with no engineered match.',
};
const restrictedCandidate: RetrievalAuthorizedCandidate = {
  recordKind: 'NARRATIVE_DOCUMENT',
  recordId: RESTRICTED_ID,
  revisionId: RESTRICTED_REVISION_ID,
  organizationId: ORGANIZATION_ID,
  displayId: 'IMPLEMENTATION_GUIDE v1',
  title: 'Restricted synthetic narrative',
  text: `Only this restricted record contains ${SECRET_QUERY}.`,
};

class ParityStore implements AiRetrievalStore {
  readonly fetched: RetrievalCandidateRef[][] = [];
  readonly listedKinds: string[][] = [];

  constructor(
    private readonly refs: RetrievalCandidateRef[],
    private readonly candidates: RetrievalAuthorizedCandidate[],
  ) {}

  async listCandidateRefs(params: {
    kinds: readonly RetrievalCandidateRef['recordKind'][];
  }): Promise<RetrievalCatalog> {
    this.listedKinds.push([...params.kinds]);
    const kinds = new Set(params.kinds);
    return {
      availability: 'READY',
      permissionVersion: 9,
      refs: this.refs.filter((ref) => kinds.has(ref.recordKind)),
    };
  }

  async fetchAuthorized(params: {
    refs: readonly RetrievalCandidateRef[];
  }): Promise<{ availability: 'READY'; candidates: RetrievalAuthorizedCandidate[] }> {
    this.fetched.push([...params.refs]);
    const authorized = new Set(params.refs.map(keyOf));
    return {
      availability: 'READY',
      candidates: this.candidates.filter((candidate) => authorized.has(keyOf(candidate))),
    };
  }
}

class ParityResolver implements AiCitationResolver {
  readonly checked: RetrievalCitation[] = [];

  async resolveAndCheck(
    _principal: AuthenticatedPrincipal,
    citation: RetrievalCitation,
  ): Promise<'AUTHORIZED'> {
    this.checked.push(citation);
    return 'AUTHORIZED';
  }
}

function principal(roleKeys: AuthenticatedPrincipal['roleKeys']): AuthenticatedPrincipal {
  return {
    organizationId: ORGANIZATION_ID,
    personId: PERSON_ID,
    sessionId: SESSION_ID,
    displayName: 'Synthetic Principal',
    email: 'principal@synthetic.invalid',
    roleKeys,
    expiresAt: '2030-01-01T00:00:00.000Z',
  };
}

function service(store: AiRetrievalStore, resolver: AiCitationResolver): AiRetrievalService {
  return new AiRetrievalService(
    store,
    new DeterministicAiRetrievalRanker(),
    resolver,
    new PolicyService(evaluatePolicy),
    { enabled: true, controlledDataAdmitted: false },
  );
}

function keyOf(value: { recordKind: string; recordId: string; revisionId: string }): string {
  return `${value.recordKind}:${value.recordId}:${value.revisionId}`;
}

describe('M4.2: the M3.2 leak test must pass identically on the current search index', () => {
  it('Given a viewer and an engineered restricted match, When retrieval runs on the current backend, Then the response is identical to the corpus without that record', async () => {
    const withRestricted = new ParityStore(
      [workRef, restrictedRef],
      [workCandidate, restrictedCandidate],
    );
    const withoutRestricted = new ParityStore([workRef], [workCandidate]);

    const [first, second] = await Promise.all([
      service(withRestricted, new ParityResolver()).retrieve(principal([]), {
        q: SECRET_QUERY,
      }),
      service(withoutRestricted, new ParityResolver()).retrieve(principal([]), {
        q: SECRET_QUERY,
      }),
    ]);

    expect(first).toEqual(second);
    expect(JSON.stringify(first)).not.toContain(SECRET_QUERY);
    expect(JSON.stringify(first)).not.toContain(RESTRICTED_ID);
    expect(JSON.stringify(first)).not.toContain(RESTRICTED_REVISION_ID);
    expect(withRestricted.listedKinds).toEqual([['WORK_ITEM', 'SOURCE_REQUIREMENT']]);
    expect(withRestricted.fetched).toEqual([[workRef]]);
  });

  it('Given the same engineered leak query, When in-memory search runs, Then the helper is labeled in-memory and stays leak-silent', async () => {
    const helper = await readFile(
      join(process.cwd(), 'apps/api/src/search/m32-leak-parity.ts'),
      'utf8',
    );
    const { withRestricted, withoutRestricted } = await runSearchLeakParity();

    expect(helper).toMatch(/In-memory only/i);
    expect(helper).toContain('InMemorySearchStore');
    expect(helper).not.toContain('PrismaSearchStore');
    expect(withRestricted).toEqual(withoutRestricted);
    expect(JSON.stringify(withRestricted)).not.toContain(SECRET_QUERY);
    expect(withRestricted.items).toEqual([]);
    expect(withRestricted.indexStatus).toBe('READY');
  });

  it('Given the current search index, When the integration spec is read, Then live leak parity uses PrismaSearchStore', async () => {
    const integration = await readFile(
      join(process.cwd(), 'apps/api/test/integration/m4-2-permission-parity.spec.ts'),
      'utf8',
    );

    expect(integration).toContain('PrismaSearchStore');
    expect(integration).toContain('M42_LEAK_QUERY');
    expect(integration).toContain('NARRATIVE_DOCUMENT');
    expect(integration).toContain('describeWithDatabase');
  });
});
