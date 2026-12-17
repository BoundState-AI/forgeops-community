// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  invalidSelector: vi.fn(),
  proxy: vi.fn(),
  releaseProxy: vi.fn(),
}));

vi.mock('./build-initiations-proxy', () => ({
  invalidBuildInitiationSelector: mocks.invalidSelector,
  proxyBuildInitiation: mocks.proxy,
  proxyBuildInitiationRelease: mocks.releaseProxy,
}));

import { GET as getCollection, POST as createDraft } from './route';
import { GET as getDraft } from './[buildInitiationId]/route';
import { PUT as saveStep } from './[buildInitiationId]/steps/[step]/route';
import { POST as validateDraft } from './[buildInitiationId]/validate/route';
import { POST as releaseDraft } from './[buildInitiationId]/release/route';

const id = '0190f000-0000-7000-8000-000000000180';
const request = new Request('https://forgeops.invalid/api/build-initiations');

describe('BUILD-02 browser BFF routes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.proxy.mockResolvedValue(new Response('{}'));
    mocks.releaseProxy.mockResolvedValue(new Response('{}'));
    mocks.invalidSelector.mockReturnValue(new Response('{}', { status: 400 }));
  });

  it('maps collection list/create with creation JSON and idempotency forwarding', async () => {
    await getCollection(request);
    await createDraft(request);

    expect(mocks.proxy).toHaveBeenNthCalledWith(1, request, '/build-initiations', {
      method: 'GET',
    });
    expect(mocks.proxy).toHaveBeenNthCalledWith(2, request, '/build-initiations', {
      method: 'POST',
      jsonBody: true,
      forwardIdempotency: true,
    });
  });

  it('maps strict detail, step-save, validation, and receipt-bound release selectors', async () => {
    await getDraft(request, { params: Promise.resolve({ buildInitiationId: id }) });
    await saveStep(request, {
      params: Promise.resolve({ buildInitiationId: id, step: 'QUALITY' }),
    });
    await validateDraft(request, { params: Promise.resolve({ buildInitiationId: id }) });
    await releaseDraft(request, { params: Promise.resolve({ buildInitiationId: id }) });

    expect(mocks.proxy).toHaveBeenNthCalledWith(1, request, `/build-initiations/${id}`, {
      method: 'GET',
    });
    expect(mocks.proxy).toHaveBeenNthCalledWith(
      2,
      request,
      `/build-initiations/${id}/steps/QUALITY`,
      { method: 'PUT', jsonBody: true, forwardIdempotency: true },
    );
    expect(mocks.proxy).toHaveBeenNthCalledWith(3, request, `/build-initiations/${id}/validate`, {
      method: 'POST',
      jsonBody: true,
    });
    expect(mocks.releaseProxy).toHaveBeenCalledWith(request, id);
  });

  it('rejects malformed detail and step selectors before proxying upstream', async () => {
    await getDraft(request, { params: Promise.resolve({ buildInitiationId: '../foreign' }) });
    await saveStep(request, {
      params: Promise.resolve({ buildInitiationId: id, step: '../release' }),
    });
    await validateDraft(request, {
      params: Promise.resolve({ buildInitiationId: 'not-a-build-id' }),
    });
    await releaseDraft(request, {
      params: Promise.resolve({ buildInitiationId: 'not-a-build-id' }),
    });

    expect(mocks.invalidSelector).toHaveBeenCalledTimes(4);
    expect(mocks.proxy).not.toHaveBeenCalled();
    expect(mocks.releaseProxy).not.toHaveBeenCalled();
  });
});
