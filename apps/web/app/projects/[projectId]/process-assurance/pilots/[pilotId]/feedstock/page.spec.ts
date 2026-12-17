// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID, SYNTHETIC_PROJECT_ID } from '@forgeops/shared';

const mocks = vi.hoisted(() => ({
  fetchProcessAssuranceFeedstock: vi.fn(),
}));

vi.mock('../../../../../../../lib/forgeops-api', () => ({
  fetchProcessAssuranceFeedstock: mocks.fetchProcessAssuranceFeedstock,
}));

vi.mock('../../../../../../../lib/session', () => ({
  withSession: async (fn: (token: string) => Promise<unknown>) => fn('session'),
}));

import FeedstockPage from './page';

describe('CS2: feedstock workbench page', () => {
  beforeEach(() => {
    mocks.fetchProcessAssuranceFeedstock.mockReset();
  });

  it('shows the empty container state', async () => {
    mocks.fetchProcessAssuranceFeedstock.mockResolvedValue({
      products: [],
      lots: [],
      containers: [],
      samples: [],
      methods: [],
      passports: [],
    });
    const html = renderToStaticMarkup(
      await FeedstockPage({
        params: Promise.resolve({
          projectId: SYNTHETIC_PROJECT_ID,
          pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
        }),
      }),
    );
    expect(html).toContain('No feedstock containers are visible');
    expect(html).toContain('PILOT / NOT PRODUCTION RELEASE');
  });
});
