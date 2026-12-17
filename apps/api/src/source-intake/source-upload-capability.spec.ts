// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { AuthenticatedPrincipal } from '@forgeops/shared';
import { describe, expect, it } from 'vitest';

import {
  assertSourceUploadBrowserRequest,
  sourceUploadPath,
  SourceUploadCapabilityCodec,
} from './source-upload-capability';

const organizationId = '018f4d9a-7b2c-7e31-8f43-100000000001';
const projectId = '018f4d9a-7b2c-7e31-8f43-100000000002';
const personId = '018f4d9a-7b2c-7e31-8f43-100000000003';
const sessionId = '018f4d9a-7b2c-7e31-8f43-100000000004';
const sourceId = '018f4d9a-7b2c-7e31-8f43-100000000005';
const jti = '018f4d9a-7b2c-7e31-8f43-100000000006';
const sha256 = 'a'.repeat(64);
const secret = 'synthetic-capability-secret-at-least-thirty-two-bytes';
const instant = new Date('2026-08-30T12:00:00.000Z');

function principal(expiresAt = '2026-08-30T13:00:00.000Z'): AuthenticatedPrincipal {
  return {
    organizationId,
    personId,
    sessionId,
    displayName: 'Synthetic DCA',
    email: 'synthetic-dca@forgeops.invalid',
    roleKeys: ['DOCUMENT_CONTROLLER_ADMIN'],
    expiresAt,
  };
}

function expected(overrides: Record<string, unknown> = {}) {
  return {
    method: 'PUT',
    path: sourceUploadPath(sourceId),
    sourceId,
    idempotencyKey: 'content-key-0001',
    contentLength: 16,
    contentDigestSha256: sha256,
    ...overrides,
  };
}

describe('SourceUploadCapabilityCodec', () => {
  it('issues a short-lived token bound to the actor session and exact upload request', () => {
    const codec = new SourceUploadCapabilityCodec(
      secret,
      'https://source-api.forgeops.invalid',
      () => instant,
      () => jti,
    );

    const issued = codec.issue({
      principal: principal(),
      projectId,
      sourceId,
      declaredByteLength: 16,
      declaredSha256: sha256,
      idempotencyKey: 'content-key-0001',
    });
    const claims = codec.verify(`Bearer ${issued.capability}`, expected());

    expect(issued).toMatchObject({
      uploadUrl: `https://source-api.forgeops.invalid${sourceUploadPath(sourceId)}`,
      expiresAt: '2026-08-30T12:05:00.000Z',
    });
    expect(new URL(issued.uploadUrl).search).toBe('');
    expect(claims).toMatchObject({
      jti,
      organizationId,
      projectId,
      sourceId,
      actorPersonId: personId,
      actorSessionId: sessionId,
      actorRoleKeys: ['DOCUMENT_CONTROLLER_ADMIN'],
      declaredByteLength: 16,
      declaredSha256: sha256,
      idempotencyKey: 'content-key-0001',
      method: 'PUT',
      path: sourceUploadPath(sourceId),
    });
    const payload = JSON.parse(
      Buffer.from(issued.capability.split('.')[1] ?? '', 'base64url').toString('utf8'),
    ) as Record<string, unknown>;
    expect(payload).not.toHaveProperty('email');
    expect(payload).not.toHaveProperty('displayName');
  });

  it('caps the capability at session expiry and rejects an already expired session', () => {
    const codec = new SourceUploadCapabilityCodec(
      secret,
      'http://localhost:4000',
      () => instant,
      () => jti,
      true,
    );
    expect(
      codec.issue({
        principal: principal('2026-08-30T12:01:00.000Z'),
        projectId,
        sourceId,
        declaredByteLength: 16,
        declaredSha256: sha256,
        idempotencyKey: 'content-key-0001',
      }).expiresAt,
    ).toBe('2026-08-30T12:01:00.000Z');
    expect(() =>
      codec.issue({
        principal: principal('2026-08-30T11:59:59.000Z'),
        projectId,
        sourceId,
        declaredByteLength: 16,
        declaredSha256: sha256,
        idempotencyKey: 'content-key-0001',
      }),
    ).toThrow('invalid or expired');
  });

  it.each([
    ['method', { method: 'POST' }],
    ['path', { path: `${sourceUploadPath(sourceId)}/other` }],
    ['source', { sourceId: jti }],
    ['idempotency key', { idempotencyKey: 'content-key-0002' }],
    ['length', { contentLength: 17 }],
    ['digest', { contentDigestSha256: 'b'.repeat(64) }],
  ])('rejects a mismatched %s with the same redacted failure', (_label, override) => {
    const codec = new SourceUploadCapabilityCodec(
      secret,
      'https://source-api.forgeops.invalid',
      () => instant,
      () => jti,
    );
    const issued = codec.issue({
      principal: principal(),
      projectId,
      sourceId,
      declaredByteLength: 16,
      declaredSha256: sha256,
      idempotencyKey: 'content-key-0001',
    });

    expect(() => codec.verify(`Bearer ${issued.capability}`, expected(override))).toThrow(
      'The upload capability is invalid or expired.',
    );
  });

  it('rejects tampering, malformed bearer input, and expiry without reflecting the token', () => {
    let now = instant;
    const codec = new SourceUploadCapabilityCodec(
      secret,
      'https://source-api.forgeops.invalid',
      () => now,
      () => jti,
    );
    const issued = codec.issue({
      principal: principal(),
      projectId,
      sourceId,
      declaredByteLength: 16,
      declaredSha256: sha256,
      idempotencyKey: 'content-key-0001',
    });
    const last = issued.capability.at(-1);
    const tampered = `${issued.capability.slice(0, -1)}${last === 'a' ? 'b' : 'a'}`;

    for (const authorization of [undefined, 'Basic synthetic', `Bearer ${tampered}`]) {
      try {
        codec.verify(authorization, expected());
        throw new Error('Expected capability verification to fail.');
      } catch (error) {
        expect(error).toMatchObject({
          code: 'UNAUTHENTICATED',
          message: 'The upload capability is invalid or expired.',
        });
        expect(String(error)).not.toContain(issued.capability);
      }
    }

    now = new Date('2026-08-30T12:05:01.000Z');
    expect(() => codec.verify(`Bearer ${issued.capability}`, expected())).toThrow(
      'The upload capability is invalid or expired.',
    );
  });

  it('fails closed on weak secrets and non-origin public API URLs', () => {
    expect(
      () =>
        new SourceUploadCapabilityCodec(
          'short',
          'https://source-api.forgeops.invalid',
          () => instant,
        ),
    ).toThrow('at least 32 bytes');
    expect(
      () =>
        new SourceUploadCapabilityCodec(
          secret,
          'https://source-api.forgeops.invalid/private?token=no',
          () => instant,
        ),
    ).toThrow('must be an exact HTTPS origin');
    expect(
      () =>
        new SourceUploadCapabilityCodec(
          secret,
          'http://localhost:4000',
          () => instant,
          () => jti,
        ),
    ).toThrow('exact HTTPS origin');
  });
});

describe('source upload browser boundary', () => {
  it('accepts only the exact configured origin with browser CORS metadata', () => {
    expect(() =>
      assertSourceUploadBrowserRequest(
        {
          origin: 'https://web.forgeops.invalid',
          fetchSite: 'cross-site',
          fetchMode: 'cors',
          fetchDest: 'empty',
        },
        'https://web.forgeops.invalid',
      ),
    ).not.toThrow();

    for (const request of [
      { origin: undefined, fetchSite: undefined, fetchMode: undefined, fetchDest: undefined },
      {
        origin: 'https://attacker.invalid',
        fetchSite: 'cross-site',
        fetchMode: 'cors',
        fetchDest: 'empty',
      },
      {
        origin: 'https://web.forgeops.invalid',
        fetchSite: 'cross-site',
        fetchMode: 'navigate',
        fetchDest: 'document',
      },
    ]) {
      expect(() =>
        assertSourceUploadBrowserRequest(request, 'https://web.forgeops.invalid'),
      ).toThrow('not issued by the web application');
    }
  });
});
