// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, open, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';

import type { MultipartPart, SourceObjectStore } from './source-intake.ports';
import { abortableRead, abortableSourceBytes } from './source-read-cancellation';

const SAFE_BUCKET = /^[A-Za-z0-9][A-Za-z0-9._-]{2,62}$/u;
const SAFE_OBJECT_KEY = /^[A-Za-z0-9._/-]+$/u;
const SAFE_UPLOAD_ID = /^[A-Za-z0-9._:-]{8,512}$/u;

export class LocalSourceObjectStore implements SourceObjectStore {
  private readonly root: string;

  constructor(root: string) {
    this.root = resolve(root);
  }

  async begin(
    input: Parameters<SourceObjectStore['begin']>[0],
  ): Promise<{ multipartUploadId: string }> {
    this.objectPath(input.bucket, input.objectKey);
    const multipartUploadId = randomUUID();
    await mkdir(this.multipartPath(multipartUploadId), { recursive: true });
    return { multipartUploadId };
  }

  async writePart(input: {
    bucket: string;
    objectKey: string;
    multipartUploadId: string;
    partNumber: number;
    bytes: Uint8Array;
  }): Promise<MultipartPart> {
    this.objectPath(input.bucket, input.objectKey);
    const part = this.partPath(input.multipartUploadId, input.partNumber);
    const handle = await open(part, 'wx');
    try {
      await handle.write(input.bytes);
      await handle.sync();
    } finally {
      await handle.close();
    }
    return {
      partNumber: input.partNumber,
      etag: createHash('sha256').update(input.bytes).digest('hex'),
    };
  }

  async complete(input: {
    bucket: string;
    objectKey: string;
    multipartUploadId: string;
    parts: readonly MultipartPart[];
  }): Promise<{ objectVersion: string; etag: string }> {
    const target = this.objectPath(input.bucket, input.objectKey);
    const temporary = `${target}.complete-${input.multipartUploadId}`;
    await mkdir(dirname(target), { recursive: true });
    const output = await open(temporary, 'wx');
    const digest = createHash('sha256');
    let complete = false;
    try {
      for (const part of input.parts) {
        const bytes = await readFile(this.partPath(input.multipartUploadId, part.partNumber));
        digest.update(bytes);
        await output.write(bytes);
      }
      await output.sync();
      await output.close();
      await rename(temporary, target);
      const etag = digest.digest('hex');
      const objectVersion = `local-${etag}`;
      await writeFile(`${target}.lineage.json`, JSON.stringify({ objectVersion, etag }), {
        encoding: 'utf8',
        flag: 'wx',
      });
      complete = true;
      await rm(this.multipartPath(input.multipartUploadId), { recursive: true, force: true });
      return { objectVersion, etag };
    } finally {
      if (!complete) {
        await output.close().catch(() => undefined);
        await rm(temporary, { force: true }).catch(() => undefined);
      }
    }
  }

  async abort(input: {
    bucket: string;
    objectKey: string;
    multipartUploadId: string;
  }): Promise<void> {
    this.objectPath(input.bucket, input.objectKey);
    await rm(this.multipartPath(input.multipartUploadId), { recursive: true, force: true });
  }

  async head(input: Parameters<SourceObjectStore['head']>[0]): Promise<{
    exists: boolean;
    byteLength: number | null;
    etag: string | null;
    objectVersion: string | null;
  }> {
    try {
      const path = this.objectPath(input.bucket, input.objectKey);
      input.signal?.throwIfAborted();
      const details = await abortableRead(stat(path), input.signal);
      if (!details.isFile()) {
        return { exists: false, byteLength: null, etag: null, objectVersion: null };
      }
      const lineage = JSON.parse(
        await readFile(`${path}.lineage.json`, { encoding: 'utf8', signal: input.signal }),
      ) as unknown;
      if (!isLocalLineage(lineage)) throw new Error('Local source object lineage is invalid.');
      if (input.objectVersion && input.objectVersion !== lineage.objectVersion) {
        return { exists: false, byteLength: null, etag: null, objectVersion: null };
      }
      return { exists: true, byteLength: details.size, ...lineage };
    } catch (error) {
      if (isMissing(error)) {
        return { exists: false, byteLength: null, etag: null, objectVersion: null };
      }
      throw error;
    }
  }

  async delete(input: {
    bucket: string;
    objectKey: string;
    objectVersion: string | null;
  }): Promise<void> {
    const path = this.objectPath(input.bucket, input.objectKey);
    await Promise.all([rm(path, { force: true }), rm(`${path}.lineage.json`, { force: true })]);
  }

  async openRead(
    input: Parameters<SourceObjectStore['openRead']>[0],
  ): Promise<AsyncIterable<Uint8Array>> {
    const path = this.objectPath(input.bucket, input.objectKey);
    input.signal?.throwIfAborted();
    const lineage = JSON.parse(
      await readFile(`${path}.lineage.json`, { encoding: 'utf8', signal: input.signal }),
    ) as unknown;
    if (!isLocalLineage(lineage) || input.objectVersion !== lineage.objectVersion) {
      throw new Error('Local source object version does not match the requested lineage.');
    }
    return abortableSourceBytes(createReadStream(path), input.signal);
  }

  async reapStaleMultipart(input: { before: Date }): Promise<number> {
    const multipartRoot = resolve(this.root, '.multipart');
    let entries;
    try {
      entries = await readdir(multipartRoot, { withFileTypes: true });
    } catch (error) {
      if (isMissing(error)) return 0;
      throw error;
    }
    let reaped = 0;
    for (const entry of entries) {
      if (!entry.isDirectory() || !SAFE_UPLOAD_ID.test(entry.name)) continue;
      const path = this.multipartPath(entry.name);
      const details = await stat(path);
      if (details.mtime >= input.before) continue;
      await rm(path, { recursive: true, force: true });
      reaped += 1;
    }
    return reaped;
  }

  private objectPath(bucket: string, objectKey: string): string {
    if (!SAFE_BUCKET.test(bucket) || !SAFE_OBJECT_KEY.test(objectKey) || objectKey.includes('..')) {
      throw new Error('Unsafe source-intake object address.');
    }
    const candidate = resolve(this.root, bucket, objectKey);
    if (!candidate.startsWith(`${this.root}${sep}`)) {
      throw new Error('Source-intake object address escaped its configured root.');
    }
    return candidate;
  }

  private multipartPath(uploadId: string): string {
    if (!SAFE_UPLOAD_ID.test(uploadId)) throw new Error('Unsafe multipart upload identity.');
    return resolve(this.root, '.multipart', uploadId);
  }

  private partPath(uploadId: string, partNumber: number): string {
    if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > 10_000) {
      throw new Error('Invalid multipart part number.');
    }
    return resolve(this.multipartPath(uploadId), `part-${String(partNumber).padStart(5, '0')}`);
  }
}

export interface S3CompatibleMultipartClient {
  begin(input: {
    bucket: string;
    objectKey: string;
    mediaType: string;
    retentionUntil: Date | null;
  }): Promise<{ multipartUploadId: string }>;
  writePart(input: {
    bucket: string;
    objectKey: string;
    multipartUploadId: string;
    partNumber: number;
    bytes: Uint8Array;
  }): Promise<MultipartPart>;
  complete(input: {
    bucket: string;
    objectKey: string;
    multipartUploadId: string;
    parts: readonly MultipartPart[];
  }): Promise<{ objectVersion: string; etag: string }>;
  abort(input: { bucket: string; objectKey: string; multipartUploadId: string }): Promise<void>;
  head(input: Parameters<SourceObjectStore['head']>[0]): Promise<{
    exists: boolean;
    byteLength: number | null;
    etag: string | null;
    objectVersion: string | null;
  }>;
  openRead(input: Parameters<SourceObjectStore['openRead']>[0]): Promise<AsyncIterable<Uint8Array>>;
  delete(input: { bucket: string; objectKey: string; objectVersion: string | null }): Promise<void>;
}

export interface AwsS3CompatibleConfig {
  region: string;
  endpoint?: string;
  forcePathStyle: boolean;
  credentials?: { accessKeyId: string; secretAccessKey: string };
}

type AwsCommandConstructor = new (input: Record<string, unknown>) => unknown;
type AwsS3Sdk = {
  S3Client: new (input: Record<string, unknown>) => {
    send(
      command: unknown,
      options?: { abortSignal: AbortSignal },
    ): Promise<Record<string, unknown>>;
  };
  CreateMultipartUploadCommand: AwsCommandConstructor;
  UploadPartCommand: AwsCommandConstructor;
  CompleteMultipartUploadCommand: AwsCommandConstructor;
  AbortMultipartUploadCommand: AwsCommandConstructor;
  HeadObjectCommand: AwsCommandConstructor;
  GetObjectCommand: AwsCommandConstructor;
  DeleteObjectCommand: AwsCommandConstructor;
};

const AWS_S3_MODULE: string = '@aws-sdk/client-s3';

/** Concrete AWS SDK v3 client for MinIO and S3-compatible providers; credentials use the SDK chain. */
export class AwsSdkS3CompatibleMultipartClient implements S3CompatibleMultipartClient {
  private readonly sdk = loadAwsS3Sdk();
  private readonly client = this.sdk.then(
    (loaded) =>
      new loaded.S3Client({
        region: this.config.region,
        ...(this.config.endpoint ? { endpoint: this.config.endpoint } : {}),
        forcePathStyle: this.config.forcePathStyle,
        ...(this.config.credentials ? { credentials: this.config.credentials } : {}),
      }),
  );

  constructor(private readonly config: AwsS3CompatibleConfig) {}

  async begin(input: {
    bucket: string;
    objectKey: string;
    mediaType: string;
    retentionUntil: Date | null;
  }): Promise<{ multipartUploadId: string }> {
    const [sdk, client] = await Promise.all([this.sdk, this.client]);
    const result = await client.send(
      new sdk.CreateMultipartUploadCommand({
        Bucket: input.bucket,
        Key: input.objectKey,
        ContentType: input.mediaType,
        ...(input.retentionUntil
          ? { ObjectLockMode: 'COMPLIANCE', ObjectLockRetainUntilDate: input.retentionUntil }
          : {}),
      }),
    );
    return { multipartUploadId: requiredString(result['UploadId'], 'multipart upload ID') };
  }

  async writePart(input: {
    bucket: string;
    objectKey: string;
    multipartUploadId: string;
    partNumber: number;
    bytes: Uint8Array;
  }): Promise<MultipartPart> {
    const [sdk, client] = await Promise.all([this.sdk, this.client]);
    const result = await client.send(
      new sdk.UploadPartCommand({
        Bucket: input.bucket,
        Key: input.objectKey,
        UploadId: input.multipartUploadId,
        PartNumber: input.partNumber,
        Body: input.bytes,
      }),
    );
    return { partNumber: input.partNumber, etag: requiredString(result['ETag'], 'part ETag') };
  }

  async complete(input: {
    bucket: string;
    objectKey: string;
    multipartUploadId: string;
    parts: readonly MultipartPart[];
  }): Promise<{ objectVersion: string; etag: string }> {
    const [sdk, client] = await Promise.all([this.sdk, this.client]);
    const result = await client.send(
      new sdk.CompleteMultipartUploadCommand({
        Bucket: input.bucket,
        Key: input.objectKey,
        UploadId: input.multipartUploadId,
        MultipartUpload: {
          Parts: input.parts.map((part) => ({ ETag: part.etag, PartNumber: part.partNumber })),
        },
      }),
    );
    return {
      objectVersion: requiredString(result['VersionId'], 'object version'),
      etag: requiredString(result['ETag'], 'object ETag'),
    };
  }

  async abort(input: {
    bucket: string;
    objectKey: string;
    multipartUploadId: string;
  }): Promise<void> {
    const [sdk, client] = await Promise.all([this.sdk, this.client]);
    await client.send(
      new sdk.AbortMultipartUploadCommand({
        Bucket: input.bucket,
        Key: input.objectKey,
        UploadId: input.multipartUploadId,
      }),
    );
  }

  async head(input: Parameters<SourceObjectStore['head']>[0]): Promise<{
    exists: boolean;
    byteLength: number | null;
    etag: string | null;
    objectVersion: string | null;
  }> {
    const [sdk, client] = await Promise.all([this.sdk, this.client]);
    try {
      const result = await client.send(
        new sdk.HeadObjectCommand({
          Bucket: input.bucket,
          Key: input.objectKey,
          ...(input.objectVersion ? { VersionId: input.objectVersion } : {}),
        }),
        input.signal ? { abortSignal: input.signal } : undefined,
      );
      return {
        exists: true,
        byteLength: typeof result['ContentLength'] === 'number' ? result['ContentLength'] : null,
        etag: requiredString(result['ETag'], 'object ETag'),
        objectVersion: requiredString(result['VersionId'], 'object version'),
      };
    } catch (error) {
      if (isS3Missing(error)) {
        return { exists: false, byteLength: null, etag: null, objectVersion: null };
      }
      throw error;
    }
  }

  async openRead(
    input: Parameters<SourceObjectStore['openRead']>[0],
  ): Promise<AsyncIterable<Uint8Array>> {
    const [sdk, client] = await Promise.all([this.sdk, this.client]);
    const result = await client.send(
      new sdk.GetObjectCommand({
        Bucket: input.bucket,
        Key: input.objectKey,
        ...(input.objectVersion ? { VersionId: input.objectVersion } : {}),
      }),
      input.signal ? { abortSignal: input.signal } : undefined,
    );
    const body = result['Body'];
    if (isAsyncBytes(body)) return abortableSourceBytes(body, input.signal);
    throw new Error('S3-compatible GetObject did not return an async byte stream.');
  }

  async delete(input: {
    bucket: string;
    objectKey: string;
    objectVersion: string | null;
  }): Promise<void> {
    const [sdk, client] = await Promise.all([this.sdk, this.client]);
    await client.send(
      new sdk.DeleteObjectCommand({
        Bucket: input.bucket,
        Key: input.objectKey,
        ...(input.objectVersion ? { VersionId: input.objectVersion } : {}),
      }),
    );
  }
}

/** MinIO and production S3 SDK adapters implement the same provider-neutral client. */
export class S3CompatibleSourceObjectStore implements SourceObjectStore {
  constructor(private readonly client: S3CompatibleMultipartClient) {}

  begin: SourceObjectStore['begin'] = (input) => this.client.begin(input);
  writePart: SourceObjectStore['writePart'] = (input) => this.client.writePart(input);
  complete: SourceObjectStore['complete'] = (input) => this.client.complete(input);
  abort: SourceObjectStore['abort'] = (input) => this.client.abort(input);
  head: SourceObjectStore['head'] = (input) => this.client.head(input);
  openRead: SourceObjectStore['openRead'] = (input) => this.client.openRead(input);
  delete: SourceObjectStore['delete'] = (input) => this.client.delete(input);
  // Production buckets must enforce AbortIncompleteMultipartUpload lifecycle;
  // remote enumeration is intentionally not granted to the application role.
  reapStaleMultipart: SourceObjectStore['reapStaleMultipart'] = async () => 0;
}

function isMissing(error: unknown): boolean {
  return (
    error !== null &&
    typeof error === 'object' &&
    'code' in error &&
    (error as { code?: unknown }).code === 'ENOENT'
  );
}

function isLocalLineage(value: unknown): value is { objectVersion: string; etag: string } {
  return (
    value !== null &&
    typeof value === 'object' &&
    typeof (value as Record<string, unknown>)['objectVersion'] === 'string' &&
    typeof (value as Record<string, unknown>)['etag'] === 'string'
  );
}

async function loadAwsS3Sdk(): Promise<AwsS3Sdk> {
  const loaded: unknown = await import(AWS_S3_MODULE);
  if (!loaded || typeof loaded !== 'object') throw new Error('The AWS S3 SDK could not be loaded.');
  const sdk = loaded as Partial<AwsS3Sdk>;
  const required = [
    sdk.S3Client,
    sdk.CreateMultipartUploadCommand,
    sdk.UploadPartCommand,
    sdk.CompleteMultipartUploadCommand,
    sdk.AbortMultipartUploadCommand,
    sdk.HeadObjectCommand,
    sdk.GetObjectCommand,
    sdk.DeleteObjectCommand,
  ];
  if (required.some((value) => typeof value !== 'function')) {
    throw new Error('The AWS S3 SDK is missing required multipart commands.');
  }
  return sdk as AwsS3Sdk;
}

function requiredString(value: unknown, label: string): string {
  const parsed = optionalString(value);
  if (!parsed) throw new Error(`S3-compatible provider omitted ${label}.`);
  return parsed;
}

function optionalString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function isS3Missing(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const record = error as Record<string, unknown>;
  const metadata = record['$metadata'];
  const status =
    metadata && typeof metadata === 'object'
      ? (metadata as Record<string, unknown>)['httpStatusCode']
      : null;
  return status === 404 || record['name'] === 'NotFound' || record['Code'] === 'NoSuchKey';
}

function isAsyncBytes(value: unknown): value is AsyncIterable<Uint8Array> {
  return (
    value !== null &&
    typeof value === 'object' &&
    Symbol.asyncIterator in value &&
    typeof (value as { [Symbol.asyncIterator]?: unknown })[Symbol.asyncIterator] === 'function'
  );
}
