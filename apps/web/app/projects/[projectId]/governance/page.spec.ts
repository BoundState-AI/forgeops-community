// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  fetchDecisions: vi.fn(),
  fetchDirectory: vi.fn(),
  fetchRisks: vi.fn(),
  notFound: vi.fn(),
  withSession: vi.fn(),
}));

vi.mock('next/navigation', () => ({ notFound: mocks.notFound }));
vi.mock('../../../../lib/forgeops-api', () => ({
  fetchDecisions: mocks.fetchDecisions,
  fetchDirectory: mocks.fetchDirectory,
  fetchRisks: mocks.fetchRisks,
}));
vi.mock('../../../../lib/session', () => ({ withSession: mocks.withSession }));
vi.mock('./decision-create-form', () => ({ DecisionCreateForm: () => null }));
vi.mock('./risk-create-form', () => ({ RiskCreateForm: () => null }));

import GovernanceListPage from './page';

const projectId = '0190f000-0000-7000-8000-000000000090';
const decisionId = '0190f000-0000-7000-8000-000000000200';
const riskId = '0190f000-0000-7000-8000-000000000500';

describe('governance list page decisions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.withSession.mockImplementation((callback: (token: string) => Promise<unknown>) =>
      callback('synthetic-session'),
    );
    mocks.fetchDirectory.mockResolvedValue({ people: [], roles: [], sites: [] });
    mocks.fetchRisks.mockResolvedValue([]);
  });

  it('loads only the route project and renders durable decision links', async () => {
    mocks.fetchDecisions.mockResolvedValue([
      {
        id: decisionId,
        projectId,
        displayId: 'DEC-000001',
        createdAt: '2026-08-15T12:00:00.000Z',
      },
    ]);

    const page = await GovernanceListPage({ params: Promise.resolve({ projectId }) });
    const html = renderToStaticMarkup(page);

    expect(mocks.fetchDecisions).toHaveBeenCalledWith('synthetic-session', projectId);
    expect(html).toContain('DEC-000001');
    expect(html).toContain(`/projects/${projectId}/governance/${decisionId}`);
    expect(html).toContain('1 records');
  });
});

describe('governance risk list page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.withSession.mockImplementation((callback: (token: string) => Promise<unknown>) =>
      callback('synthetic-session'),
    );
    mocks.fetchDirectory.mockResolvedValue({ people: [], roles: [], sites: [] });
    mocks.fetchDecisions.mockResolvedValue([]);
  });

  it('loads risks scoped to the route project and renders durable risk links', async () => {
    mocks.fetchRisks.mockResolvedValue([
      {
        id: riskId,
        projectId,
        displayId: 'RISK-000042',
        createdAt: '2026-08-15T12:00:00.000Z',
      },
    ]);

    const page = await GovernanceListPage({ params: Promise.resolve({ projectId }) });
    const html = renderToStaticMarkup(page);

    expect(mocks.fetchRisks).toHaveBeenCalledWith('synthetic-session', projectId);
    expect(html).toContain('RISK-000042');
    expect(html).toContain(`/projects/${projectId}/governance/risks/${riskId}`);
    expect(html).toContain('1 records');
  });
});
