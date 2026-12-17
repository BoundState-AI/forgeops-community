// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  AwsSdkS3CompatibleMultipartClient,
  LocalSourceObjectStore,
  S3CompatibleSourceObjectStore,
} from './source-object-stores';

describe('LocalSourceObjectStore', () => {
  const roots: string[] = [];
  afterEach(async () => {
    await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
  });

  async function store() {
    const root = await mkdtemp(join(tmpdir(), 'forgeops-tail01-'));
    roots.push(root);
    return { root, store: new LocalSourceObjectStore(root) };
  }

  it('keeps parts invisible until atomic completion', async () => {
    const fixture = await store();
    const address = {
      bucket: 'synthetic-source-bucket',
      objectKey: 'organizations/a/projects/b/source-intakes/c/source.txt',
    };
    const begun = await fixture.store.begin({
      ...address,
      mediaType: 'text/plain',
      retentionUntil: null,
    });
    const part1 = await fixture.store.writePart({
      ...address,
      multipartUploadId: begun.multipartUploadId,
      partNumber: 1,
      bytes: Buffer.from('synthetic '),
    });
    expect(await fixture.store.head({ ...address, objectVersion: null })).toMatchObject({
      exists: false,
    });
    const part2 = await fixture.store.writePart({
      ...address,
      multipartUploadId: begun.multipartUploadId,
      partNumber: 2,
      bytes: Buffer.from('source'),
    });
    const completed = await fixture.store.complete({
      ...address,
      multipartUploadId: begun.multipartUploadId,
      parts: [part1, part2],
    });
    expect(completed.objectVersion).toMatch(/^local-/u);
    expect(
      await fixture.store.head({ ...address, objectVersion: completed.objectVersion }),
    ).toMatchObject({
      exists: true,
      byteLength: 16,
      objectVersion: completed.objectVersion,
      etag: completed.etag,
    });
    const chunks: Uint8Array[] = [];
    for await (const chunk of await fixture.store.openRead({
      ...address,
      objectVersion: completed.objectVersion,
    }))
      chunks.push(chunk);
    expect(Buffer.concat(chunks).toString('utf8')).toBe('synthetic source');
    expect(await readFile(join(fixture.root, address.bucket, address.objectKey), 'utf8')).toBe(
      'synthetic source',
    );
  });

  it('aborts an incomplete upload without publishing an object', async () => {
    const fixture = await store();
    const address = {
      bucket: 'synthetic-source-bucket',
      objectKey: 'organizations/a/projects/b/source-intakes/c/source.txt',
    };
    const begun = await fixture.store.begin({
      ...address,
      mediaType: 'text/plain',
      retentionUntil: null,
    });
    await fixture.store.writePart({
      ...address,
      multipartUploadId: begun.multipartUploadId,
      partNumber: 1,
      bytes: Buffer.from('discarded'),
    });
    await fixture.store.abort({ ...address, multipartUploadId: begun.multipartUploadId });
    expect(await fixture.store.head({ ...address, objectVersion: null })).toMatchObject({
      exists: false,
    });
  });

  it('reaps only stale local multipart directories left before database attachment', async () => {
    const fixture = await store();
    const address = {
      bucket: 'synthetic-source-bucket',
      objectKey: 'organizations/a/projects/b/source-intakes/c/source.txt',
    };
    const stale = await fixture.store.begin({
      ...address,
      mediaType: 'text/plain',
      retentionUntil: null,
    });
    const active = await fixture.store.begin({
      ...address,
      mediaType: 'text/plain',
      retentionUntil: null,
    });
    const old = new Date('2026-08-29T00:00:00.000Z');
    await utimes(join(fixture.root, '.multipart', stale.multipartUploadId), old, old);

    await expect(
      fixture.store.reapStaleMultipart({ before: new Date('2026-08-30T00:00:00.000Z') }),
    ).resolves.toBe(1);
    await expect(
      fixture.store.writePart({
        ...address,
        multipartUploadId: active.multipartUploadId,
        partNumber: 1,
        bytes: Buffer.from('active'),
      }),
    ).resolves.toMatchObject({ partNumber: 1 });
  });
});

describe.runIf(process.env['RUN_SOURCE_INTAKE_MINIO'] === 'true')(
  'MinIO source object integration',
  () => {
    it('completes multipart content and reads the exact head/version lineage', async () => {
      const endpoint = process.env['SOURCE_INTAKE_S3_ENDPOINT'];
      const region = process.env['SOURCE_INTAKE_S3_REGION'];
      const bucket = process.env['SOURCE_INTAKE_BUCKET'];
      if (!endpoint || !region || !bucket)
        throw new Error('MinIO integration configuration missing.');
      const store = new S3CompatibleSourceObjectStore(
        new AwsSdkS3CompatibleMultipartClient({ endpoint, region, forcePathStyle: true }),
      );
      const address = {
        bucket,
        objectKey: `synthetic-tests/${randomUUID()}/original`,
      };
      const bytes = Buffer.from('synthetic MinIO source');
      const begun = await store.begin({
        ...address,
        mediaType: 'text/plain',
        retentionUntil: null,
      });
      try {
        const part = await store.writePart({
          ...address,
          multipartUploadId: begun.multipartUploadId,
          partNumber: 1,
          bytes,
        });
        const completed = await store.complete({
          ...address,
          multipartUploadId: begun.multipartUploadId,
          parts: [part],
        });
        expect(
          await store.head({ ...address, objectVersion: completed.objectVersion }),
        ).toMatchObject({
          exists: true,
          byteLength: bytes.byteLength,
          objectVersion: completed.objectVersion,
        });
        const chunks: Uint8Array[] = [];
        for await (const chunk of await store.openRead({
          ...address,
          objectVersion: completed.objectVersion,
        })) {
          chunks.push(chunk);
        }
        expect(Buffer.concat(chunks).equals(bytes)).toBe(true);
        await store.delete({ ...address, objectVersion: completed.objectVersion });
      } catch (error) {
        await store
          .abort({ ...address, multipartUploadId: begun.multipartUploadId })
          .catch(() => undefined);
        throw error;
      }
    }, 30_000);
  },
);
