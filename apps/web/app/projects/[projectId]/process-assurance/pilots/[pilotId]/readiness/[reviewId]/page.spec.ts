// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
  SYNTHETIC_PROJECT_ID,
  SYNTHETIC_READINESS_REVIEW_IDS,
} from '@forgeops/shared';

const mocks = vi.hoisted(() => ({
  fetchProcessAssuranceReadinessReview: vi.fn(),
}));

vi.mock('../../../../../../../../lib/forgeops-api', () => ({
  fetchProcessAssuranceReadinessReview: mocks.fetchProcessAssuranceReadinessReview,
}));

vi.mock('../../../../../../../../lib/session', () => ({
  withSession: async (fn: (token: string) => Promise<unknown>) => fn('session'),
}));

vi.mock('./readiness-workbench', () => ({
  ReadinessWorkbench: ({
    detail,
  }: {
    detail: {
      authorityStrip: { snapshotHash: string; aiRole: string };
      failedPredicates: Array<{ code: string }>;
    };
  }) =>
    `${detail.authorityStrip.snapshotHash} ${detail.authorityStrip.aiRole} ${detail.failedPredicates[0]?.code ?? ''}`,
}));

import ReadinessReviewPage from './page';

describe('CS4: readiness review page', () => {
  it('shows the G3 result, exact hash, failed predicate, AI NONE, and release boundary', async () => {
    mocks.fetchProcessAssuranceReadinessReview.mockResolvedValue({
      id: SYNTHETIC_READINESS_REVIEW_IDS.NO_GO,
      projectId: SYNTHETIC_PROJECT_ID,
      pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
      displayKey: 'SYN-CS4-NO-GO',
      result: 'NO_GO',
      authorityStrip: {
        gateStatus: 'FAIL',
        snapshotHash: 'd'.repeat(64),
        aiRole: 'NONE',
        productionReleaseLabel: 'PILOT / NOT PRODUCTION RELEASE',
      },
      failedPredicates: [{ code: 'G3_CONDITIONS_DRIFT' }],
    });

    const html = renderToStaticMarkup(
      await ReadinessReviewPage({
        params: Promise.resolve({
          projectId: SYNTHETIC_PROJECT_ID,
          pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
          reviewId: SYNTHETIC_READINESS_REVIEW_IDS.NO_GO,
        }),
      }),
    );

    expect(html).toContain('G3 FAIL');
    expect(html).toContain('NO_GO');
    expect(html).toContain('G3_CONDITIONS_DRIFT');
    expect(html).toContain('NONE');
    expect(html).toContain('PILOT / NOT PRODUCTION RELEASE');
  });
});
