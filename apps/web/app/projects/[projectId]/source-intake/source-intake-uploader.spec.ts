// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import {
  AmbiguousTransportUploadError,
  ConfirmedApiUploadError,
  SourceIntakeApiError,
  SourceIntakeSessionExpiredError,
  SourceIntakeUploader,
  contentDigestHeader,
  contentIdempotencyKeyAfterFailure,
  directUploadHttpError,
  preservesScanRetryKey,
  readBoundSourceUploadResult,
  readUploadCapability,
  sha256Hex,
  sourceIntakeErrorMessage,
} from './source-intake-uploader';

// The nested canonicalization panel uses the App Router; these pure rendering
// tests provide that framework boundary without changing their role assertions.
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

const sourceId = '018f4d9a-7b2c-7e31-8f43-100000000005';

describe('SourceIntakeUploader', () => {
  it('renders controlled batch and recovery cues without object-store authority', () => {
    const html = renderToStaticMarkup(
      createElement(SourceIntakeUploader, {
        projectId: '018f4d9a-7b2c-7e31-8f43-100000000002',
        canMutate: true,
      }),
    );
    expect(html).toContain('Controlled source intake');
    expect(html).toContain('50 MiB each · 3 concurrent');
    expect(html).toContain('Project intake lineage');
    expect(html).not.toContain('storageObjectKey');
    expect(html).not.toContain('multipartUploadId');
  });

  it('hides mutation controls for a read-only role while preserving lineage access', () => {
    const html = renderToStaticMarkup(
      createElement(SourceIntakeUploader, {
        projectId: '018f4d9a-7b2c-7e31-8f43-100000000002',
        canMutate: false,
      }),
    );
    expect(html).toContain('read-only for your current role');
    expect(html).toContain('Project intake lineage');
    expect(html).not.toContain('Choose source files');
  });

  it('rotates the content idempotency key after a confirmed terminal API failure', () => {
    const createKey = vi.fn(() => 'source-content-next');

    expect(
      contentIdempotencyKeyAfterFailure(
        'source-content-current',
        new ConfirmedApiUploadError('Upload returned 422.'),
        createKey,
      ),
    ).toBe('source-content-next');
    expect(createKey).toHaveBeenCalledOnce();
  });

  it('preserves the content idempotency key after ambiguous transport loss', () => {
    const createKey = vi.fn(() => 'source-content-next');

    expect(
      contentIdempotencyKeyAfterFailure(
        'source-content-current',
        new AmbiguousTransportUploadError('The upload connection failed.'),
        createKey,
      ),
    ).toBe('source-content-current');
    expect(createKey).not.toHaveBeenCalled();
  });

  it('returns an expired browser session to the same project intake route', () => {
    const navigate = vi.fn();
    const projectId = '018f4d9a-7b2c-7e31-8f43-100000000002';

    expect(
      sourceIntakeErrorMessage(new SourceIntakeSessionExpiredError('expired'), projectId, navigate),
    ).toBe('Your session expired. Sign in again.');
    expect(navigate).toHaveBeenCalledWith(
      `/login?next=${encodeURIComponent(`/projects/${projectId}/source-intake`)}`,
    );
  });

  it('keeps capability 401 failures inline instead of treating them as browser-session expiry', () => {
    const error = directUploadHttpError(401, { message: 'The upload capability is invalid.' });

    expect(error).toBeInstanceOf(ConfirmedApiUploadError);
    expect(error).not.toBeInstanceOf(SourceIntakeSessionExpiredError);
    expect(error.message).toBe('The upload capability is invalid.');
  });

  it('preserves a scan-retry key only while the exact request remains in flight', () => {
    expect(preservesScanRetryKey(new SourceIntakeApiError(409, 'VERSION_CONFLICT', 'busy'))).toBe(
      true,
    );
    expect(preservesScanRetryKey(new SourceIntakeApiError(409, 'CONFLICT', 'terminal'))).toBe(
      false,
    );
    expect(preservesScanRetryKey(new Error('network'))).toBe(false);
  });

  it('computes the browser digest and emits canonical Content-Digest syntax', async () => {
    const sha256 = await sha256Hex(new Blob(['abc']));

    expect(sha256).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(contentDigestHeader(sha256)).toBe(
      `sha-256=:${Buffer.from(sha256, 'hex').toString('base64')}:`,
    );
    expect(() => contentDigestHeader('not-a-digest')).toThrow('SHA-256 digest');
  });

  it('accepts only an unexpired HTTPS capability for the exact source path', () => {
    const value = {
      uploadUrl: `https://source-api.forgeops.invalid/api/v1/source-intake-uploads/${sourceId}/content`,
      capability: 'fo1.synthetic_payload.synthetic_signature',
      expiresAt: new Date(Date.now() + 300_000).toISOString(),
    };

    expect(readUploadCapability(value, sourceId)).toEqual(value);
    for (const invalid of [
      { ...value, uploadUrl: 'not a URL' },
      { ...value, uploadUrl: `${value.uploadUrl}?capability=leak` },
      {
        ...value,
        uploadUrl: value.uploadUrl.replace(sourceId, '018f4d9a-7b2c-7e31-8f43-100000000006'),
      },
      { ...value, capability: 'not-a-capability' },
      { ...value, expiresAt: '2020-01-01T00:00:00.000Z' },
      { ...value, expiresAt: new Date(Date.now() + 600_000).toISOString() },
    ]) {
      expect(() => readUploadCapability(invalid, sourceId)).toThrow('invalid capability response');
    }
  });

  it('accepts upload results only when identity, digest, and length match the request', () => {
    const projectId = '018f4d9a-7b2c-7e31-8f43-100000000002';
    const sha256 = 'a'.repeat(64);
    const value = {
      outcome: 'STORED',
      source: {
        id: sourceId,
        projectId,
        fileName: 'synthetic.txt',
        extension: 'txt',
        declaredMediaType: 'text/plain',
        mediaType: 'text/plain',
        declaredByteLength: 16,
        byteLength: 16,
        pageCount: null,
        sha256,
        status: 'ACCEPTED',
        uploadState: 'COMPLETED',
        scanState: 'CLEAN',
        quarantineReason: null,
        duplicateOfId: null,
        retention: { policy: 'PROJECT_LIFETIME' },
        retainedUntil: null,
        failure: null,
        receivedAt: '2026-08-30T12:00:00.000Z',
        createdAt: '2026-08-30T11:59:00.000Z',
        createdByPersonId: '018f4d9a-7b2c-7e31-8f43-100000000003',
      },
    };
    const expected = { projectId, sourceId, sha256, byteLength: 16 };

    expect(readBoundSourceUploadResult(value, expected)).toEqual(value);
    expect(() =>
      readBoundSourceUploadResult(
        { ...value, source: { ...value.source, sha256: 'b'.repeat(64) } },
        expected,
      ),
    ).toThrow('does not match');
  });
});
