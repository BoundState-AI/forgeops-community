// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  fetchManagerWorkDashboard: vi.fn(),
  fetchOperationalAnalysis: vi.fn(),
  fetchPersonalWorkDashboard: vi.fn(),
  fetchPrincipal: vi.fn(),
  withSession: vi.fn(),
}));

vi.mock('../../../lib/forgeops-api', () => ({
  fetchManagerWorkDashboard: mocks.fetchManagerWorkDashboard,
  fetchOperationalAnalysis: mocks.fetchOperationalAnalysis,
  fetchPersonalWorkDashboard: mocks.fetchPersonalWorkDashboard,
  fetchPrincipal: mocks.fetchPrincipal,
}));
vi.mock('../../../lib/session', () => ({ withSession: mocks.withSession }));

import WorkDashboardPage from './page';

const ORG = '0190f000-0000-7000-8000-000000000001';
const WORK = '0190f000-0000-7000-8000-0000000000c1';

function emptyMetric(key: string, label: string) {
  return {
    key,
    label,
    summary: 'None.',
    count: 0,
    sources: [],
    hasMore: false,
    scanTruncated: false,
  };
}

describe('work dashboard operational analysis', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.withSession.mockImplementation((callback: (token: string) => Promise<unknown>) =>
      callback('synthetic-session'),
    );
    mocks.fetchPrincipal.mockResolvedValue({
      organizationId: ORG,
      personId: '0190f000-0000-7000-8000-000000000002',
      roleKeys: ['PROGRAM_PROJECT_MANAGER'],
    });
    mocks.fetchPersonalWorkDashboard.mockResolvedValue({
      organizationId: ORG,
      personId: '0190f000-0000-7000-8000-000000000002',
      generatedAt: '2026-08-16T12:00:00.000Z',
      metrics: [],
      priorityConflicts: [],
    });
    mocks.fetchManagerWorkDashboard.mockResolvedValue({
      organizationId: ORG,
      generatedAt: '2026-08-16T12:00:00.000Z',
      metrics: [],
      workload: [],
      workloadHasMore: false,
      priorityDistribution: [],
      priorityDistributionHasMore: false,
      blockedByCause: [],
      blockedByCauseHasMore: false,
      priorityConflicts: [],
    });
  });

  it('loads operational analysis for managers and renders openable source links', async () => {
    mocks.fetchOperationalAnalysis.mockResolvedValue({
      organizationId: ORG,
      generatedAt: '2026-08-16T12:00:00.000Z',
      availability: 'READY',
      disclaimer: 'Results are limited to your authorized data.',
      metrics: [
        {
          key: 'STALLED_WORK',
          label: 'Stalled work',
          summary: '1 authorized finding(s) for stalled work.',
          count: 1,
          sources: [
            {
              recordKind: 'WORK_ITEM',
              recordId: WORK,
              revisionId: null,
              displayId: 'WORK-000042',
              title: 'Synthetic stalled follow-up',
              detail: 'Last update 2026-07-01T00:00:00.000Z.',
              openPath: `/work/${WORK}`,
            },
          ],
          hasMore: false,
          scanTruncated: false,
        },
        emptyMetric('OWNERSHIP_GAPS', 'Ownership gaps'),
        emptyMetric('BOTTLENECK_PATTERNS', 'Bottleneck patterns'),
        emptyMetric('REPEATED_REVIEW_FAILURES', 'Repeated review failures'),
        emptyMetric('INCONSISTENT_DATES', 'Inconsistent dates'),
        emptyMetric('WORKLOAD_IMBALANCE', 'Workload imbalance'),
        emptyMetric('LIKELY_SCHEDULE_SLIPPAGE', 'Likely schedule slippage'),
        emptyMetric('MISSING_EVIDENCE', 'Missing evidence'),
        emptyMetric('CONTRADICTORY_RECORDS', 'Contradictory records'),
      ],
    });

    const page = await WorkDashboardPage();
    const html = renderToStaticMarkup(page);

    expect(mocks.fetchOperationalAnalysis).toHaveBeenCalledWith('synthetic-session');
    expect(html).toContain('data-testid="operational-analysis"');
    expect(html).toContain('WORK-000042');
    expect(html).toContain(`/work/${WORK}`);
    expect(html).toContain('Operational analysis');
  });

  it('does not fetch operational analysis for non-managers', async () => {
    mocks.fetchPrincipal.mockResolvedValue({
      organizationId: ORG,
      personId: '0190f000-0000-7000-8000-000000000002',
      roleKeys: ['ENGINEER'],
    });

    const page = await WorkDashboardPage();
    const html = renderToStaticMarkup(page);

    expect(mocks.fetchOperationalAnalysis).not.toHaveBeenCalled();
    expect(html).not.toContain('data-testid="operational-analysis"');
  });
});
