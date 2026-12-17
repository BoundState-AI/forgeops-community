// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { AuthenticatedPrincipal } from '@forgeops/shared';
import type { Request } from 'express';
import { describe, expect, it, vi } from 'vitest';

import {
  SourceUploadCapabilityController,
  SourceUploadContentController,
} from './source-upload-capability.controller';
import type { SourceUploadCapabilityService } from './source-upload-capability.service';

const projectId = '018f4d9a-7b2c-7e31-8f43-100000000002';
const sourceId = '018f4d9a-7b2c-7e31-8f43-100000000005';
const sha256 = 'a'.repeat(64);
const principal = {
  organizationId: '018f4d9a-7b2c-7e31-8f43-100000000001',
  personId: '018f4d9a-7b2c-7e31-8f43-100000000003',
  sessionId: '018f4d9a-7b2c-7e31-8f43-100000000004',
  roleKeys: ['DOCUMENT_CONTROLLER_ADMIN'],
} as AuthenticatedPrincipal;

describe('source upload capability controllers', () => {
  it('mints from authenticated metadata without accepting source bytes', async () => {
    const result = {
      uploadUrl: `https://source-api.forgeops.invalid/api/v1/source-intake-uploads/${sourceId}/content`,
      capability: 'fo1.synthetic.signature',
      expiresAt: '2026-08-30T12:05:00.000Z',
    };
    const service = { assertAvailable: vi.fn(), mint: vi.fn().mockResolvedValue(result) };
    const controller = new SourceUploadCapabilityController(
      service as unknown as SourceUploadCapabilityService,
    );
    const body = { contentDigestSha256: sha256 };

    await expect(
      controller.mint(principal, projectId, sourceId, 'content-key-0001', body),
    ).resolves.toBe(result);
    expect(service.mint).toHaveBeenCalledWith(
      principal,
      projectId,
      sourceId,
      'content-key-0001',
      body,
    );
  });

  it('passes exact browser metadata and the request stream to capability redemption', async () => {
    const result = { outcome: 'STORED', source: { id: sourceId } };
    const service = { assertAvailable: vi.fn(), upload: vi.fn().mockResolvedValue(result) };
    const controller = new SourceUploadContentController(
      service as unknown as SourceUploadCapabilityService,
    );
    const request = { method: 'PUT' } as Request;
    const digest = `sha-256=:${Buffer.from(sha256, 'hex').toString('base64')}:`;

    await expect(
      controller.upload(
        sourceId,
        'Bearer fo1.synthetic.signature',
        'content-key-0001',
        'application/octet-stream',
        '16',
        digest,
        'https://web.forgeops.invalid',
        'cross-site',
        'cors',
        'empty',
        request,
      ),
    ).resolves.toBe(result);
    expect(service.upload).toHaveBeenCalledWith({
      authorization: 'Bearer fo1.synthetic.signature',
      browserRequest: {
        origin: 'https://web.forgeops.invalid',
        fetchSite: 'cross-site',
        fetchMode: 'cors',
        fetchDest: 'empty',
      },
      allowedOrigin: expect.any(String),
      method: 'PUT',
      sourceId,
      idempotencyKey: 'content-key-0001',
      contentLength: 16,
      contentDigestSha256: sha256,
      body: request,
    });
  });

  it('rejects non-stream content before capability redemption', async () => {
    const service = { assertAvailable: vi.fn(), upload: vi.fn() };
    const controller = new SourceUploadContentController(
      service as unknown as SourceUploadCapabilityService,
    );

    await expect(
      controller.upload(
        sourceId,
        undefined,
        undefined,
        'application/json',
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        { method: 'PUT' } as Request,
      ),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    expect(service.upload).not.toHaveBeenCalled();
  });

  it('returns controlled unavailability before parsing or reading an upload body', async () => {
    const unavailable = Object.assign(new Error('Controlled source intake is unavailable.'), {
      code: 'SERVICE_UNAVAILABLE',
      statusCode: 503,
    });
    const service = {
      assertAvailable: vi.fn(() => {
        throw unavailable;
      }),
      upload: vi.fn(),
    };
    const controller = new SourceUploadContentController(
      service as unknown as SourceUploadCapabilityService,
    );

    await expect(
      controller.upload(
        sourceId,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        { method: 'PUT' } as Request,
      ),
    ).rejects.toBe(unavailable);
    expect(service.upload).not.toHaveBeenCalled();
  });
});
