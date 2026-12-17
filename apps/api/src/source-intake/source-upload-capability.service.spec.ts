// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { AuthenticatedPrincipal } from '@forgeops/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { PolicyService } from '../policy/policy.service';
import type { InternalSourceIntake, SourceIntakeStore } from './source-intake.ports';
import type { SourceIntakeService } from './source-intake.service';
import { SourceUploadCapabilityService } from './source-upload-capability.service';
import { SourceUploadCapabilityCodec } from './source-upload-capability';

const organizationId = '018f4d9a-7b2c-7e31-8f43-100000000001';
const projectId = '018f4d9a-7b2c-7e31-8f43-100000000002';
const personId = '018f4d9a-7b2c-7e31-8f43-100000000003';
const sessionId = '018f4d9a-7b2c-7e31-8f43-100000000004';
const sourceId = '018f4d9a-7b2c-7e31-8f43-100000000005';
const jti = '018f4d9a-7b2c-7e31-8f43-100000000006';
const sha256 = 'a'.repeat(64);
const idempotencyKey = 'content-key-0001';
const instant = new Date('2026-08-30T12:00:00.000Z');
const principal: AuthenticatedPrincipal = {
  organizationId,
  personId,
  sessionId,
  displayName: 'Synthetic DCA',
  email: 'synthetic-dca@forgeops.invalid',
  roleKeys: ['DOCUMENT_CONTROLLER_ADMIN'],
  expiresAt: '2026-08-30T13:00:00.000Z',
};

describe('SourceUploadCapabilityService', () => {
  const store = {
    projectAccess: vi.fn(),
    find: vi.fn(),
    consumeUploadCapability: vi.fn(),
  };
  const intake = { uploadContent: vi.fn() };
  const policy = { authorize: vi.fn() };
  const admission = { isAvailable: vi.fn(() => true), assertAvailable: vi.fn() };
  const capabilities = new SourceUploadCapabilityCodec(
    'synthetic-capability-secret-at-least-thirty-two-bytes',
    'https://source-api.forgeops.invalid',
    () => instant,
    () => jti,
  );

  function service(): SourceUploadCapabilityService {
    return new SourceUploadCapabilityService(
      store as unknown as SourceIntakeStore,
      intake as unknown as SourceIntakeService,
      capabilities,
      policy as unknown as PolicyService,
      admission,
      false,
    );
  }

  beforeEach(() => {
    vi.clearAllMocks();
    admission.isAvailable.mockReturnValue(true);
    admission.assertAvailable.mockReset();
    store.projectAccess.mockResolvedValue({
      roleKeys: ['DOCUMENT_CONTROLLER_ADMIN'],
      governanceClassification: 'SYNTHETIC',
    });
    store.find.mockResolvedValue({
      id: sourceId,
      organizationId,
      projectId,
      declaredByteLength: 16,
      clientSha256: sha256,
    } as InternalSourceIntake);
    store.consumeUploadCapability.mockResolvedValue(true);
    intake.uploadContent.mockResolvedValue({ outcome: 'STORED', source: { id: sourceId } });
  });

  it('refuses minting and redemption before policy, session, or storage access when unavailable', async () => {
    admission.assertAvailable.mockImplementation(() => {
      throw Object.assign(new Error('Controlled source intake is unavailable.'), {
        code: 'SERVICE_UNAVAILABLE',
        statusCode: 503,
      });
    });

    await expect(minted()).rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE', statusCode: 503 });
    await expect(
      service().upload({
        authorization: undefined,
        browserRequest: {
          origin: undefined,
          fetchSite: undefined,
          fetchMode: undefined,
          fetchDest: undefined,
        },
        allowedOrigin: 'https://web.forgeops.invalid',
        method: 'PUT',
        sourceId,
        idempotencyKey,
        contentLength: 16,
        contentDigestSha256: sha256,
        body: (async function* () {
          yield Buffer.from('synthetic source');
        })(),
      }),
    ).rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE', statusCode: 503 });
    expect(policy.authorize).not.toHaveBeenCalled();
    expect(store.projectAccess).not.toHaveBeenCalled();
    expect(store.consumeUploadCapability).not.toHaveBeenCalled();
    expect(intake.uploadContent).not.toHaveBeenCalled();
  });

  async function minted() {
    return service().mint(principal, projectId, sourceId, idempotencyKey, {
      contentDigestSha256: sha256,
    });
  }

  it('mints only after coarse policy, live scoped DCA, and tenant-bound source checks', async () => {
    const result = await minted();

    expect(policy.authorize).toHaveBeenCalledWith({
      principal,
      action: 'tailoring.source_intake.create',
      resource: { organizationId },
    });
    expect(store.projectAccess).toHaveBeenCalledWith(organizationId, projectId, personId);
    expect(store.find).toHaveBeenCalledWith(organizationId, projectId, sourceId);
    expect(result.uploadUrl).toBe(
      `https://source-api.forgeops.invalid/api/v1/source-intake-uploads/${sourceId}/content`,
    );
    expect(result.capability).toMatch(/^fo1\./u);
  });

  it('conceals inaccessible projects and missing sources before minting', async () => {
    store.projectAccess.mockResolvedValueOnce(null);
    await expect(minted()).rejects.toMatchObject({ code: 'NOT_FOUND', statusCode: 404 });
    expect(store.find).not.toHaveBeenCalled();

    store.find.mockResolvedValueOnce(null);
    await expect(minted()).rejects.toMatchObject({ code: 'NOT_FOUND', statusCode: 404 });
  });

  it('rejects digest drift from the durable intent', async () => {
    await expect(
      service().mint(principal, projectId, sourceId, idempotencyKey, {
        contentDigestSha256: 'b'.repeat(64),
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('rechecks the signed session before entering the unchanged streaming pipeline', async () => {
    const issued = await minted();
    const body = (async function* () {
      yield Buffer.from('synthetic source');
    })();

    const result = await service().upload({
      authorization: `Bearer ${issued.capability}`,
      browserRequest: {
        origin: 'https://web.forgeops.invalid',
        fetchSite: 'cross-site',
        fetchMode: 'cors',
        fetchDest: 'empty',
      },
      allowedOrigin: 'https://web.forgeops.invalid',
      method: 'PUT',
      sourceId,
      idempotencyKey,
      contentLength: 16,
      contentDigestSha256: sha256,
      body,
    });

    expect(store.consumeUploadCapability).toHaveBeenCalledWith({
      organizationId,
      personId,
      sessionId,
      sourceId,
      jti,
      requestFingerprint: sha256,
    });
    expect(intake.uploadContent).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId,
        personId,
        sessionId,
        roleKeys: ['DOCUMENT_CONTROLLER_ADMIN'],
      }),
      projectId,
      sourceId,
      idempotencyKey,
      16,
      sha256,
      body,
    );
    expect(result).toMatchObject({ outcome: 'STORED' });
  });

  it('fails closed before content handling when the bound session was revoked', async () => {
    const issued = await minted();
    store.consumeUploadCapability.mockResolvedValue(false);

    await expect(
      service().upload({
        authorization: `Bearer ${issued.capability}`,
        browserRequest: {
          origin: 'https://web.forgeops.invalid',
          fetchSite: 'cross-site',
          fetchMode: 'cors',
          fetchDest: 'empty',
        },
        allowedOrigin: 'https://web.forgeops.invalid',
        method: 'PUT',
        sourceId,
        idempotencyKey,
        contentLength: 16,
        contentDigestSha256: sha256,
        body: (async function* () {
          yield Buffer.from('synthetic source');
        })(),
      }),
    ).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(intake.uploadContent).not.toHaveBeenCalled();
  });

  it('rejects a changed retry binding before a session or object-store operation', async () => {
    const issued = await minted();

    await expect(
      service().upload({
        authorization: `Bearer ${issued.capability}`,
        browserRequest: {
          origin: 'https://web.forgeops.invalid',
          fetchSite: 'cross-site',
          fetchMode: 'cors',
          fetchDest: 'empty',
        },
        allowedOrigin: 'https://web.forgeops.invalid',
        method: 'PUT',
        sourceId,
        idempotencyKey: 'content-key-0002',
        contentLength: 16,
        contentDigestSha256: sha256,
        body: (async function* () {
          yield Buffer.from('synthetic source');
        })(),
      }),
    ).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(store.consumeUploadCapability).not.toHaveBeenCalled();
    expect(intake.uploadContent).not.toHaveBeenCalled();
  });
});
