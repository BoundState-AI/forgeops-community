// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  fetchDraft: vi.fn(),
  fetchDirectory: vi.fn(),
  fetchPrincipal: vi.fn(),
  fetchReceipt: vi.fn(),
  notFound: vi.fn(),
  withSession: vi.fn(),
}));

vi.mock('next/navigation', () => ({ notFound: mocks.notFound }));
vi.mock('../../../../lib/build-initiations-api', () => ({
  fetchBuildInitiation: mocks.fetchDraft,
  fetchBuildInitiationDirectory: mocks.fetchDirectory,
  fetchBuildInitiationPrincipal: mocks.fetchPrincipal,
  fetchBuildInitiationReleaseReceipt: mocks.fetchReceipt,
}));
vi.mock('../../../../lib/forgeops-api', () => ({
  ForgeOpsApiError: class ForgeOpsApiError extends Error {
    constructor(readonly status: number) {
      super('Synthetic API error.');
    }
  },
}));
vi.mock('../../../../lib/session', () => ({ withSession: mocks.withSession }));
vi.mock('../build-initiation-wizard', () => ({
  BuildInitiationWizard: ({
    initialDraft,
    people,
    principalOrganizationId,
    principalPersonId,
  }: {
    initialDraft: { id: string };
    people: Array<{ id: string }>;
    principalOrganizationId: string;
    principalPersonId: string;
  }) =>
    createElement(
      'div',
      {
        'data-directory-count': people.length,
        'data-draft-id': initialDraft.id,
        'data-organization-id': principalOrganizationId,
        'data-person-id': principalPersonId,
      },
      'Synthetic wizard',
    ),
}));
vi.mock('../build-initiation-release-panel', () => ({
  ImmutableReleaseReceipt: ({ receipt }: { receipt: { buildId: string } }) =>
    createElement('div', { 'data-release-build-id': receipt.buildId }, 'Recovered release receipt'),
}));

import BuildInitiationDraftPage from './page';
import { ForgeOpsApiError } from '../../../../lib/forgeops-api';

const draftId = '0190f000-0000-7000-8000-000000000180';
const organizationId = '0190f000-0000-7000-8000-000000000001';
const personId = '0190f000-0000-7000-8000-000000000026';

describe('BUILD-02 draft detail page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.withSession.mockImplementation((callback: (sessionToken: string) => Promise<unknown>) =>
      callback('synthetic-session'),
    );
    mocks.fetchDraft.mockResolvedValue({
      id: draftId,
      state: 'DRAFT',
      version: 3,
      sections: { scope: { projectName: 'Synthetic draft project' } },
    });
    mocks.fetchPrincipal.mockResolvedValue({ organizationId, personId });
    mocks.fetchDirectory.mockResolvedValue({
      people: [
        { id: '0190f000-0000-7000-8000-000000000021', status: 'ACTIVE' },
        { id: '0190f000-0000-7000-8000-000000000022', status: 'INACTIVE' },
      ],
    });
  });

  it('loads the exact strict draft with an encoded session return path and mounts the wizard', async () => {
    const html = renderToStaticMarkup(
      await BuildInitiationDraftPage({ params: Promise.resolve({ buildInitiationId: draftId }) }),
    );

    expect(mocks.withSession).toHaveBeenCalledWith(
      expect.any(Function),
      `/projects/builds/${draftId}`,
    );
    expect(mocks.fetchPrincipal).toHaveBeenCalledWith('synthetic-session');
    expect(mocks.fetchDraft).toHaveBeenCalledWith('synthetic-session', draftId, organizationId);
    expect(mocks.fetchDirectory).toHaveBeenCalledWith('synthetic-session', organizationId);
    expect(html).toContain('Synthetic draft project');
    expect(html).toContain(`data-draft-id="${draftId}"`);
    expect(html).toContain('data-directory-count="1"');
    expect(html).toContain(`data-organization-id="${organizationId}"`);
    expect(html).toContain(`data-person-id="${personId}"`);
    expect(html).toContain('Release requires an exact validated report and explicit confirmation');
    expect(mocks.fetchReceipt).not.toHaveBeenCalled();
  });

  it('canonicalizes an uppercase UUID route before session recovery and API access', async () => {
    const canonicalId = '0190fabc-0000-7000-8000-000000000180';
    mocks.fetchDraft.mockResolvedValue({
      id: canonicalId,
      state: 'DRAFT',
      version: 3,
      sections: { scope: { projectName: 'Synthetic canonical draft' } },
    });

    await BuildInitiationDraftPage({
      params: Promise.resolve({ buildInitiationId: canonicalId.toUpperCase() }),
    });

    expect(mocks.withSession).toHaveBeenCalledWith(
      expect.any(Function),
      `/projects/builds/${canonicalId}`,
    );
    expect(mocks.fetchDraft).toHaveBeenCalledWith('synthetic-session', canonicalId, organizationId);
  });

  it('recovers and renders the immutable receipt when a released initiation is reopened', async () => {
    const buildId = '0190f000-0000-7000-8000-000000000190';
    mocks.fetchDraft.mockResolvedValue({
      id: draftId,
      state: 'RELEASED',
      version: 9,
      sections: { scope: { projectName: 'Synthetic released project' } },
    });
    mocks.fetchReceipt.mockResolvedValue({ buildId });

    const html = renderToStaticMarkup(
      await BuildInitiationDraftPage({ params: Promise.resolve({ buildInitiationId: draftId }) }),
    );

    expect(mocks.fetchReceipt).toHaveBeenCalledWith(
      'synthetic-session',
      expect.objectContaining({ id: draftId, state: 'RELEASED' }),
    );
    expect(html).toContain(`data-release-build-id="${buildId}"`);
    expect(html).toContain('Released initiation version 9');
  });

  it('rejects a malformed route selector before session or API access', async () => {
    await expect(
      BuildInitiationDraftPage({ params: Promise.resolve({ buildInitiationId: '../other' }) }),
    ).resolves.toBeNull();
    expect(mocks.notFound).toHaveBeenCalledOnce();
    expect(mocks.withSession).not.toHaveBeenCalled();
    expect(mocks.fetchDraft).not.toHaveBeenCalled();
  });

  it.each([403, 404])('conceals an unavailable draft returned with status %s', async (status) => {
    mocks.fetchDraft.mockRejectedValue(
      new ForgeOpsApiError(status, 'Synthetic unavailable draft.'),
    );

    await expect(
      BuildInitiationDraftPage({ params: Promise.resolve({ buildInitiationId: draftId }) }),
    ).resolves.toBeNull();
    expect(mocks.notFound).toHaveBeenCalledOnce();
  });

  it('rethrows service failures so the explicit route error boundary renders', async () => {
    const failure = new ForgeOpsApiError(503, 'Synthetic unavailable service.');
    mocks.fetchDraft.mockRejectedValue(failure);

    await expect(
      BuildInitiationDraftPage({ params: Promise.resolve({ buildInitiationId: draftId }) }),
    ).rejects.toBe(failure);
    expect(mocks.notFound).not.toHaveBeenCalled();
  });
});
