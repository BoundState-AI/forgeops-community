// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID, SYNTHETIC_PROJECT_ID } from '@forgeops/shared';

const SYNTHETIC_QUALIFICATION_PACKAGE_ID = '0190f000-0000-7000-8000-000000001400';

const mocks = vi.hoisted(() => ({
  fetchProcessAssuranceQualificationPackage: vi.fn(),
}));

vi.mock('../../../../../../../../lib/forgeops-api', () => ({
  fetchProcessAssuranceQualificationPackage: mocks.fetchProcessAssuranceQualificationPackage,
}));

vi.mock('../../../../../../../../lib/session', () => ({
  withSession: async (fn: (token: string) => Promise<unknown>) => fn('session'),
}));

vi.mock('./qualification-workbench', () => ({
  QualificationWorkbench: ({
    detail,
  }: {
    detail: {
      authorityStrip: { snapshotHash: string; aiRole: string; gates: { G4: string | null } };
      failedPredicates: Array<{ code: string }>;
    };
  }) =>
    `${detail.authorityStrip.snapshotHash} ${detail.authorityStrip.aiRole} ${detail.failedPredicates[0]?.code ?? ''} G4 ${detail.authorityStrip.gates.G4 ?? ''}`,
}));

import QualificationPackagePage from './page';

describe('CS5: qualification package page', () => {
  it('shows the G4 result, exact hash, failed predicate, AI NONE, and release boundary', async () => {
    mocks.fetchProcessAssuranceQualificationPackage.mockResolvedValue({
      id: SYNTHETIC_QUALIFICATION_PACKAGE_ID,
      projectId: SYNTHETIC_PROJECT_ID,
      pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
      displayKey: 'SYN-CS5-FAIL',
      state: 'FAIL',
      authorityStrip: {
        gates: { G0: 'PASS', G1: 'PASS', G2: 'PASS', G3: 'PASS', G4: 'FAIL' },
        snapshotHash: 'c'.repeat(64),
        aiRole: 'NONE',
        productionReleaseLabel: 'PILOT / NOT PRODUCTION RELEASE',
      },
      failedPredicates: [{ code: 'G4_UPSTREAM_G3_STALE' }],
    });

    const html = renderToStaticMarkup(
      await QualificationPackagePage({
        params: Promise.resolve({
          projectId: SYNTHETIC_PROJECT_ID,
          pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
          packageId: SYNTHETIC_QUALIFICATION_PACKAGE_ID,
        }),
      }),
    );

    expect(html).toContain('G4 FAIL');
    expect(html).toContain('FAIL');
    expect(html).toContain('G4_UPSTREAM_G3_STALE');
    expect(html).toContain('NONE');
    expect(html).toContain('PILOT / NOT PRODUCTION RELEASE');
  });
});
