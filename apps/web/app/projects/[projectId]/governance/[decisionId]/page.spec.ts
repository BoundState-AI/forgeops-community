// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DecisionDetail, Person } from '@forgeops/shared';

const mocks = vi.hoisted(() => ({
  fetchDecision: vi.fn(),
  fetchDirectory: vi.fn(),
  notFound: vi.fn(),
  withSession: vi.fn(),
}));

vi.mock('next/navigation', () => ({ notFound: mocks.notFound }));
vi.mock('../../../../../lib/forgeops-api', () => ({
  fetchDecision: mocks.fetchDecision,
  fetchDirectory: mocks.fetchDirectory,
}));
vi.mock('../../../../../lib/session', () => ({ withSession: mocks.withSession }));
vi.mock('../decision-revision-form', () => ({ DecisionRevisionForm: () => null }));
vi.mock('../decision-relationship-form', () => ({ DecisionRelationshipForm: () => null }));

import DecisionDetailPage from './page';

const organizationId = '0190f000-0000-7000-8000-000000000001';
const projectId = '0190f000-0000-7000-8000-000000000090';
const otherProjectId = '0190f000-0000-7000-8000-000000000091';
const decisionId = '0190f000-0000-7000-8000-000000000200';
const revisionId = '0190f000-0000-7000-8000-000000000201';
const ownerId = '0190f000-0000-7000-8000-000000000002';
const authorityId = '0190f000-0000-7000-8000-000000000003';
const targetId = '0190f000-0000-7000-8000-000000000300';

const people = [
  { id: ownerId, displayName: 'Synthetic Owner' },
  { id: authorityId, displayName: 'Synthetic Authority' },
] as Person[];

function detail(decisionProjectId = projectId): DecisionDetail {
  return {
    decision: {
      id: decisionId,
      organizationId,
      projectId: decisionProjectId,
      displayId: 'DEC-000001',
      createdByPersonId: ownerId,
      createdAt: '2026-08-15T12:00:00.000Z',
    },
    latestRevision: {
      id: revisionId,
      organizationId,
      decisionId,
      revisionNumber: 1,
      question: 'Which route is controlled?',
      context: null,
      constraints: null,
      selectedOption: 'Route A',
      rationale: 'Route A preserves the immutable evidence chain.',
      evidenceSummary: 'Synthetic verified evidence.',
      dissentOrUncertainty: null,
      decisionOwnerPersonId: ownerId,
      decisionAuthorityPersonId: authorityId,
      decisionDate: '2026-08-15T12:00:00.000Z',
      reconsiderationTrigger: null,
      reviewDate: null,
      recordedByPersonId: ownerId,
      predecessorRevisionId: null,
      createdAt: '2026-08-15T12:00:00.000Z',
    },
    revisions: [],
    alternatives: [
      {
        id: '0190f000-0000-7000-8000-000000000202',
        organizationId,
        decisionRevisionId: revisionId,
        ordinal: 0,
        label: 'Route A',
        description: 'Controlled route',
        selected: true,
      },
    ],
    consultedParticipants: [],
    affectedLinks: [
      {
        id: '0190f000-0000-7000-8000-000000000500',
        organizationId,
        type: 'AFFECTS',
        source: {
          objectType: 'Decision',
          objectId: decisionId,
          revision: { kind: 'DECISION_REVISION', revisionId },
        },
        target: {
          objectType: 'WorkItem',
          objectId: targetId,
          revision: { kind: 'WORK_ITEM_VERSION', version: 3 },
        },
        createdByPersonId: ownerId,
        createdAt: '2026-08-15T12:00:00.000Z',
        validFrom: '2026-08-15T12:00:00.000Z',
        validTo: null,
        confidence: null,
        sourceRationale: null,
        effectiveState: 'ACTIVE',
        pinDelta: {
          target: {
            expected: { kind: 'WORK_ITEM_VERSION', version: 3 },
            current: { kind: 'WORK_ITEM_VERSION', version: 4 },
          },
        },
      },
    ],
    evidenceLinks: [],
  };
}

describe('governance decision detail page', () => {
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

  it('renders immutable endpoint pins and directory names', async () => {
    mocks.fetchDecision.mockResolvedValue(detail());

    const page = await DecisionDetailPage({
      params: Promise.resolve({ projectId, decisionId }),
    });
    const html = renderToStaticMarkup(page);

    expect(mocks.fetchDecision).toHaveBeenCalledWith('synthetic-session', decisionId);
    expect(html).toContain('Synthetic Owner');
    expect(html).toContain('Synthetic Authority');
    expect(html).toContain(`DECISION_REVISION:${revisionId}`);
    expect(html).toContain('WORK_ITEM_VERSION:3');
    expect(html).toContain('Stale pin warning');
    expect(html).toContain('target: pinned WORK_ITEM_VERSION:3; current WORK_ITEM_VERSION:4');
  });

  it('fails closed when a decision belongs to another project', async () => {
    mocks.fetchDecision.mockResolvedValue(detail(otherProjectId));

    await expect(
      DecisionDetailPage({ params: Promise.resolve({ projectId, decisionId }) }),
    ).rejects.toThrow('NOT_FOUND');
    expect(mocks.notFound).toHaveBeenCalledOnce();
  });
});
