// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PILOT_NOT_PRODUCTION_RELEASE_LABEL,
  PROCESS_ASSURANCE_AI_ROLE,
  SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
  SYNTHETIC_PROJECT_ID,
} from '@forgeops/shared';

const mocks = vi.hoisted(() => ({
  fetchProcessAssurancePilots: vi.fn(),
  notFound: vi.fn(),
  withSession: vi.fn(),
}));

vi.mock('next/navigation', () => ({ notFound: mocks.notFound }));
vi.mock('../../../../lib/forgeops-api', () => ({
  fetchProcessAssurancePilots: mocks.fetchProcessAssurancePilots,
}));
vi.mock('../../../../lib/session', () => ({ withSession: mocks.withSession }));

import ProcessAssuranceProjectPage from './page';

describe('CS1: process-assurance project page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.withSession.mockImplementation((callback: (token: string) => Promise<unknown>) =>
      callback('synthetic-session'),
    );
  });

  it('renders the empty fail-closed state and AI role NONE', async () => {
    mocks.fetchProcessAssurancePilots.mockResolvedValue({ pilots: [], identities: [] });
    const html = renderToStaticMarkup(
      await ProcessAssuranceProjectPage({
        params: Promise.resolve({ projectId: SYNTHETIC_PROJECT_ID }),
      }),
    );

    expect(html).toContain('No process-assurance pilots are visible');
    expect(html).toContain(`AI role ${PROCESS_ASSURANCE_AI_ROLE}`);
    expect(html).toContain(PILOT_NOT_PRODUCTION_RELEASE_LABEL);
  });

  it('links a visible pilot without implying production release', async () => {
    mocks.fetchProcessAssurancePilots.mockResolvedValue({
      pilots: [
        {
          id: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
          projectId: SYNTHETIC_PROJECT_ID,
          displayKey: 'SYN-PILOT-CS-4340-4330-01',
        },
      ],
      identities: [],
    });
    const html = renderToStaticMarkup(
      await ProcessAssuranceProjectPage({
        params: Promise.resolve({ projectId: SYNTHETIC_PROJECT_ID }),
      }),
    );

    expect(html).toContain('SYN-PILOT-CS-4340-4330-01');
    expect(html).toContain(
      `/projects/${SYNTHETIC_PROJECT_ID}/process-assurance/pilots/${SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID}`,
    );
    expect(html).not.toContain('PRODUCTION RELEASE AUTHORIZED');
  });
});
