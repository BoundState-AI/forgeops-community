// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  activateTailoringScheme: vi.fn(),
  createTailoringScheme: vi.fn(),
  requireSessionToken: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock('server-only', () => ({}));
vi.mock('../../../../../lib/session', () => ({ requireSessionToken: mocks.requireSessionToken }));
vi.mock('../../../../../lib/forgeops-api', async () => {
  const actual = await vi.importActual('../../../../../lib/forgeops-api');

  return {
    ...actual,
    activateTailoringScheme: mocks.activateTailoringScheme,
    createTailoringScheme: mocks.createTailoringScheme,
  };
});

import { ForgeOpsApiError } from '../../../../../lib/forgeops-api';
import { activateTailoringSchemeAction, createTailoringSchemeAction } from './actions';

const projectId = '0190f000-0000-7000-8000-000000000090';
const tailoringSchemeId = '0190f000-0000-7000-8000-000000000091';

function schemeForm(): FormData {
  const form = new FormData();
  form.set('projectId', projectId);
  form.set('name', 'T3 acceptance scheme');
  form.set('description', 'A precise vocabulary for the seeded acceptance project.');
  form.set('activate', 'on');
  form.set(
    'codes',
    JSON.stringify([
      {
        id: 'GAP-01',
        label: 'Gap requiring acceptance',
        definition: 'The requirement is not currently met and needs an auditable closure action.',
        requiresRationale: true,
        requiresEvidence: true,
        countsAsGap: true,
        requiresExternalAcceptance: true,
        isTerminal: false,
      },
    ]),
  );

  return form;
}

function activatedScheme() {
  return {
    id: tailoringSchemeId,
    projectId,
    name: 'T3 acceptance scheme',
    description: 'A precise vocabulary for the seeded acceptance project.',
    isActive: true,
    createdAt: '2026-08-03T12:00:00.000Z',
    codes: [],
  };
}

describe('tailoring scheme server actions', () => {
  beforeEach(() => {
    mocks.activateTailoringScheme.mockReset();
    mocks.createTailoringScheme.mockReset();
    mocks.requireSessionToken.mockReset();
    mocks.revalidatePath.mockReset();
    mocks.requireSessionToken.mockResolvedValue('synthetic-session');
  });

  it('passes every code semantic flag through the creation action', async () => {
    mocks.createTailoringScheme.mockResolvedValue(activatedScheme());

    const result = await createTailoringSchemeAction({}, schemeForm());

    expect(mocks.createTailoringScheme).toHaveBeenCalledWith('synthetic-session', {
      projectId,
      name: 'T3 acceptance scheme',
      description: 'A precise vocabulary for the seeded acceptance project.',
      activate: true,
      codes: [
        {
          id: 'GAP-01',
          label: 'Gap requiring acceptance',
          definition: 'The requirement is not currently met and needs an auditable closure action.',
          requiresRationale: true,
          requiresEvidence: true,
          countsAsGap: true,
          requiresExternalAcceptance: true,
          isTerminal: false,
        },
      ],
    });
    expect(mocks.revalidatePath).toHaveBeenCalledWith(`/projects/${projectId}/tailoring`);
    expect(mocks.revalidatePath).toHaveBeenCalledWith(`/projects/${projectId}/tailoring/schemes`);
    expect(result).toEqual({ createdSchemeId: tailoringSchemeId });
  });

  it('refuses a malformed or semantically inconsistent scheme before API dispatch', async () => {
    const form = schemeForm();
    form.set(
      'codes',
      JSON.stringify([
        {
          id: 'GAP-01',
          label: 'Gap without rationale',
          definition: 'This violates the durable code semantic contract.',
          requiresRationale: false,
          requiresEvidence: false,
          countsAsGap: true,
          requiresExternalAcceptance: false,
          isTerminal: false,
        },
      ]),
    );

    const result = await createTailoringSchemeAction({}, form);

    expect(result.error).toContain('a code that counts as a gap must require a rationale');
    expect(mocks.createTailoringScheme).not.toHaveBeenCalled();
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it('activates an existing scheme and preserves an API refusal for the user', async () => {
    const form = new FormData();
    form.set('projectId', projectId);
    form.set('tailoringSchemeId', tailoringSchemeId);
    mocks.activateTailoringScheme.mockResolvedValue(activatedScheme());

    const result = await activateTailoringSchemeAction({}, form);

    expect(mocks.activateTailoringScheme).toHaveBeenCalledWith(
      'synthetic-session',
      projectId,
      tailoringSchemeId,
    );
    expect(result).toEqual({ activatedSchemeId: tailoringSchemeId });

    mocks.revalidatePath.mockReset();
    mocks.activateTailoringScheme.mockRejectedValue(
      new ForgeOpsApiError(403, 'Your role cannot manage tailoring schemes.', 'FORBIDDEN'),
    );

    const refusal = await activateTailoringSchemeAction({}, form);

    expect(refusal).toEqual({ error: 'Your role cannot manage tailoring schemes.' });
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });
});
