// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Person, RiskDetail } from '@forgeops/shared';

const mocks = vi.hoisted(() => ({
  fetchDirectory: vi.fn(),
  fetchRisk: vi.fn(),
  notFound: vi.fn(),
  withSession: vi.fn(),
}));

vi.mock('next/navigation', () => ({ notFound: mocks.notFound }));
vi.mock('../../../../../../lib/forgeops-api', () => ({
  fetchDirectory: mocks.fetchDirectory,
  fetchRisk: mocks.fetchRisk,
}));
vi.mock('../../../../../../lib/session', () => ({ withSession: mocks.withSession }));
vi.mock('../../risk-revision-form', () => ({ RiskRevisionForm: () => null }));
vi.mock('../../risk-relationship-form', () => ({ RiskRelationshipForm: () => null }));

import RiskDetailPage from './page';

const organizationId = '0190f000-0000-7000-8000-000000000001';
const projectId = '0190f000-0000-7000-8000-000000000090';
const otherProjectId = '0190f000-0000-7000-8000-000000000091';
const riskId = '0190f000-0000-7000-8000-000000000500';
const revisionId = '0190f000-0000-7000-8000-000000000501';
const mitigationOwnerId = '0190f000-0000-7000-8000-000000000004';
const workItemId = '0190f000-0000-7000-8000-000000000600';

const people = [{ id: mitigationOwnerId, displayName: 'Mitigation Owner' }] as Person[];

function detail(riskProjectId = projectId): RiskDetail {
  return {
    risk: {
      id: riskId,
      organizationId,
      projectId: riskProjectId,
      displayId: 'RISK-000042',
      createdByPersonId: mitigationOwnerId,
      createdAt: '2026-08-15T12:00:00.000Z',
    },
    latestRevision: {
      id: revisionId,
      organizationId,
      riskId,
      revisionNumber: 1,
      title: 'Battery thermal runaway',
      description: 'Cell venting under fast charge.',
      cause: 'Overcharge',
      event: 'Venting',
      consequence: 'Fire',
      likelihood: 2,
      severity: 5,
      detectability: null,
      mitigationOwnerPersonId: mitigationOwnerId,
      mitigationPlan: 'Add fuse.',
      residualLikelihood: null,
      residualSeverity: null,
      reviewDate: '2026-09-01T00:00:00.000Z',
      state: 'OPEN',
      rationale: 'Initial entry.',
      riskScore: 10,
      residualScore: null,
      recordedByPersonId: mitigationOwnerId,
      predecessorRevisionId: null,
      createdAt: '2026-08-15T12:00:00.000Z',
    },
    revisions: [],
    affectedLinks: [
      {
        id: '0190f000-0000-7000-8000-000000000701',
        organizationId,
        type: 'AFFECTS',
        source: {
          objectType: 'Risk',
          objectId: riskId,
          revision: { kind: 'RISK_REVISION', revisionId },
        },
        target: { objectType: 'Project', objectId: projectId, revision: null },
        createdByPersonId: mitigationOwnerId,
        createdAt: '2026-08-15T12:00:00.000Z',
        validFrom: '2026-08-15T12:00:00.000Z',
        validTo: null,
        confidence: null,
        sourceRationale: null,
        effectiveState: 'ACTIVE',
      },
    ],
    mitigationLinks: [
      {
        id: '0190f000-0000-7000-8000-000000000700',
        organizationId,
        type: 'MITIGATES',
        source: {
          objectType: 'WorkItem',
          objectId: workItemId,
          revision: { kind: 'WORK_ITEM_VERSION', version: 3 },
        },
        target: {
          objectType: 'Risk',
          objectId: riskId,
          revision: { kind: 'RISK_REVISION', revisionId },
        },
        createdByPersonId: mitigationOwnerId,
        createdAt: '2026-08-15T12:00:00.000Z',
        validFrom: '2026-08-15T12:00:00.000Z',
        validTo: null,
        confidence: null,
        sourceRationale: null,
        effectiveState: 'ACTIVE',
        pinDelta: {
          source: {
            expected: { kind: 'WORK_ITEM_VERSION', version: 3 },
            current: { kind: 'WORK_ITEM_VERSION', version: 4 },
          },
        },
      },
    ],
    evidenceLinks: [],
  };
}

describe('governance risk detail page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.withSession.mockImplementation((callback: (token: string) => Promise<unknown>) =>
      callback('synthetic-session'),
    );
    mocks.fetchDirectory.mockResolvedValue({ people, roles: [], sites: [] });
    mocks.notFound.mockImplementation(() => {
      throw new Error('NOT_FOUND');
    });
  });

  it('renders risk score, pin, and owner name', async () => {
    mocks.fetchRisk.mockResolvedValue(detail());

    const page = await RiskDetailPage({ params: Promise.resolve({ projectId, riskId }) });
    const html = renderToStaticMarkup(page);

    expect(mocks.fetchRisk).toHaveBeenCalledWith('synthetic-session', riskId);
    expect(html).toContain('RISK-000042');
    expect(html).toContain('Current score:');
    expect(html).toContain('10');
    expect(html).toContain('RISK_REVISION:');
    expect(html).toContain('AFFECTS Risk:');
    expect(html).toContain('Mitigation Owner');
    expect(html).toContain('WORK_ITEM_VERSION:3');
    expect(html).toContain('Stale pin warning');
    expect(html).toContain('source: pinned WORK_ITEM_VERSION:3; current WORK_ITEM_VERSION:4');
  });

  it('fails closed when a risk belongs to another project', async () => {
    mocks.fetchRisk.mockResolvedValue(detail(otherProjectId));

    await expect(
      RiskDetailPage({ params: Promise.resolve({ projectId, riskId }) }),
    ).rejects.toThrow('NOT_FOUND');
    expect(mocks.notFound).toHaveBeenCalledOnce();
  });
});
