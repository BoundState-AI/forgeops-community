// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
const aws = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock('@aws-sdk/client-s3', () => {
  class Command {
    constructor(readonly input: Record<string, unknown>) {}
  }
  return {
    S3Client: class {
      send = aws.send;
    },
    CreateMultipartUploadCommand: Command,
    UploadPartCommand: Command,
    CompleteMultipartUploadCommand: Command,
    AbortMultipartUploadCommand: Command,
    HeadObjectCommand: Command,
    GetObjectCommand: Command,
    DeleteObjectCommand: Command,
  };
});
import { AwsSdkS3CompatibleMultipartClient, LocalSourceObjectStore } from './source-object-stores';

describe('immutable object read cancellation adapters', () => {
  it('forwards S3 AbortSignal and destroys a pending response body', async () => {
    aws.send.mockReset();
    const controller = new AbortController();
    const input = {
      bucket: 'synthetic-bucket',
      objectKey: 'synthetic/original',
      objectVersion: 'synthetic-v1',
      signal: controller.signal,
    };
    const client = new AwsSdkS3CompatibleMultipartClient({
      region: 'synthetic-region',
      forcePathStyle: true,
    });
    aws.send.mockResolvedValueOnce({
      ContentLength: 9,
      ETag: 'synthetic-etag',
      VersionId: 'synthetic-v1',
    });
    await client.head(input);
    expect(aws.send).toHaveBeenLastCalledWith(expect.any(Object), {
      abortSignal: controller.signal,
    });
    const body = new Readable({
      read() {
        /* Synthetic stalled transport. */
      },
    });
    aws.send.mockResolvedValueOnce({ Body: body });
    const bytes = await client.openRead(input);
    expect(aws.send).toHaveBeenLastCalledWith(expect.any(Object), {
      abortSignal: controller.signal,
    });
    const pending = bytes[Symbol.asyncIterator]().next();
    const rejected = expect(pending).rejects.toThrow('synthetic cancellation');
    controller.abort(new Error('synthetic cancellation'));
    await rejected;
    expect(body.destroyed).toBe(true);
  });

  it('cancels a local exact-version read without changing the stored original', async () => {
    const root = await mkdtemp(join(tmpdir(), 'forgeops-tail02-cancel-'));
    try {
      const store = new LocalSourceObjectStore(root);
      const address = { bucket: 'synthetic-bucket', objectKey: 'synthetic/original' };
      const upload = await store.begin({
        ...address,
        mediaType: 'text/plain',
        retentionUntil: null,
      });
      const part = await store.writePart({
        ...address,
        ...upload,
        partNumber: 1,
        bytes: Buffer.from('synthetic'),
      });
      const completed = await store.complete({ ...address, ...upload, parts: [part] });
      const controller = new AbortController();
      const bytes = await store.openRead({
        ...address,
        objectVersion: completed.objectVersion,
        signal: controller.signal,
      });
      const pending = bytes[Symbol.asyncIterator]().next();
      const rejected = expect(pending).rejects.toThrow('synthetic cancellation');
      controller.abort(new Error('synthetic cancellation'));
      await rejected;
      await expect(
        store.head({
          ...address,
          objectVersion: completed.objectVersion,
          signal: controller.signal,
        }),
      ).rejects.toThrow();
      expect(
        await store.head({ ...address, objectVersion: completed.objectVersion }),
      ).toMatchObject({ exists: true, byteLength: 9, etag: completed.etag });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
