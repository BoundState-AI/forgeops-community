// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Gap } from '@forgeops/shared';

const mocks = vi.hoisted(() => ({
  fetchTailoringGaps: vi.fn(),
  notFound: vi.fn(),
  withSession: vi.fn(),
}));

vi.mock('next/navigation', () => ({ notFound: mocks.notFound }));
vi.mock('../../../../../lib/forgeops-api', () => ({
  fetchTailoringGaps: mocks.fetchTailoringGaps,
}));
vi.mock('../../../../../lib/session', () => ({ withSession: mocks.withSession }));

import TailoringGapHistoryPage from './page';

const projectId = '0190f000-0000-7000-8000-0000000000a5';
const supersededGapId = '0190f000-0000-7000-8000-0000000000a6';
const successorGapId = '0190f000-0000-7000-8000-0000000000a7';

function gap(overrides: Partial<Gap> = {}): Gap {
  return {
    id: supersededGapId,
    organizationId: '0190f000-0000-7000-8000-0000000000a8',
    projectId,
    sourceRequirementId: '0190f000-0000-7000-8000-0000000000a9',
    tailoringAssessmentId: '0190f000-0000-7000-8000-0000000000aa',
    condition: 'The prior assessment has an unresolved qualification condition.',
    requiresExternalAcceptance: true,
    state: 'SUPERSEDED',
    supersedesGapId: null,
    supersededAt: '2026-08-03T17:30:00.000Z',
    closedAt: null,
    closedByPersonId: null,
    closureRationale: null,
    externalAcceptanceReference: null,
    externalAcceptedAt: null,
    createdAt: '2026-08-03T12:30:00.000Z',
    closureActions: [],
    ...overrides,
  };
}

describe('tailoring gap history page', () => {
  beforeEach(() => {
    mocks.fetchTailoringGaps.mockReset();
    mocks.notFound.mockReset();
    mocks.withSession.mockReset();
    mocks.withSession.mockImplementation((callback: (token: string) => Promise<unknown>) =>
      callback('synthetic-session'),
    );
  });

  it('renders superseded gaps and their durable successor relationship from the project gap API', async () => {
    mocks.fetchTailoringGaps.mockResolvedValue([
      gap(),
      gap({
        id: successorGapId,
        tailoringAssessmentId: '0190f000-0000-7000-8000-0000000000ab',
        condition: 'A later assessment carries the current unresolved condition.',
        state: 'OPEN',
        supersedesGapId: supersededGapId,
        supersededAt: null,
      }),
    ]);

    const page = await TailoringGapHistoryPage({ params: Promise.resolve({ projectId }) });
    const html = renderToStaticMarkup(page);

    expect(mocks.fetchTailoringGaps).toHaveBeenCalledWith('synthetic-session', projectId);
    expect(html).toContain('Gap history');
    expect(html).toContain('Superseded');
    expect(html).toContain(supersededGapId);
    expect(html).toContain(successorGapId);
    expect(html).toContain('Supersedes gap');
    expect(html).toContain('Tailoring matrix');
  });
});
