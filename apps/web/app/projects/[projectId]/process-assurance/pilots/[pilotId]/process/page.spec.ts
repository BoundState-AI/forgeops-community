// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID, SYNTHETIC_PROJECT_ID } from '@forgeops/shared';

const mocks = vi.hoisted(() => ({
  fetchProcessAssuranceProcess: vi.fn(),
}));

vi.mock('../../../../../../../lib/forgeops-api', () => ({
  fetchProcessAssuranceProcess: mocks.fetchProcessAssuranceProcess,
}));

vi.mock('../../../../../../../lib/session', () => ({
  withSession: async (fn: (token: string) => Promise<unknown>) => fn('session'),
}));

import ProcessEvidencePage from './page';

describe('CS3: process evidence workbench page', () => {
  beforeEach(() => {
    mocks.fetchProcessAssuranceProcess.mockReset();
  });

  it('shows the empty transfer and envelope states', async () => {
    mocks.fetchProcessAssuranceProcess.mockResolvedValue({
      equipment: [],
      processConfigurations: [],
      runs: [],
      coupons: [],
      testResults: [],
      doePlans: [],
      transfers: [],
      envelopes: [],
    });
    const html = renderToStaticMarkup(
      await ProcessEvidencePage({
        params: Promise.resolve({
          projectId: SYNTHETIC_PROJECT_ID,
          pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
        }),
      }),
    );
    expect(html).toContain('No transfer assessments exist');
    expect(html).toContain('A single coupon can create only OBSERVED_POINT');
    expect(html).toContain('PILOT / NOT PRODUCTION RELEASE');
    expect(html).toContain('DOE is not run authority');
  });
});
