// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import { useCallback, useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react';

import {
  parseSourceIntakeCollection,
  parseSourceIntakeRecord,
  parseSourceUploadResult,
  type SourceIntakeView,
  type SourceUploadCapability,
  type SourceUploadResult,
} from './source-intake-types';
import { SourceCanonicalizationPanel } from './source-canonicalization-panel';

const MAX_CONCURRENT_UPLOADS = 3;
const MAX_BYTES = 50 * 1024 * 1024;
const ACCEPT = '.pdf,.docx,.txt,.md,.csv,.json';
type Phase = 'QUEUED' | 'CREATING' | 'UPLOADING' | 'SCANNING' | 'COMPLETE' | 'FAILED';
interface QueueItem {
  id: string;
  file: File;
  intentIdempotencyKey: string;
  contentIdempotencyKey: string;
  sha256: string | null;
  phase: Phase;
  progress: number;
  source: SourceIntakeView | null;
  outcome: SourceUploadResult['outcome'] | null;
  message: string | null;
}

export class ConfirmedApiUploadError extends Error {
  override readonly name = 'ConfirmedApiUploadError';
}

export class AmbiguousTransportUploadError extends Error {
  override readonly name = 'AmbiguousTransportUploadError';
}

export class SourceIntakeSessionExpiredError extends Error {
  override readonly name = 'SourceIntakeSessionExpiredError';
}

export class SourceIntakeApiError extends Error {
  override readonly name = 'SourceIntakeApiError';

  constructor(
    readonly status: number,
    readonly code: string | null,
    message: string,
  ) {
    super(message);
  }
}

export function sourceIntakeErrorMessage(
  error: unknown,
  projectId: string,
  navigate: (href: string) => void = (href) => window.location.assign(href),
): string {
  if (error instanceof SourceIntakeSessionExpiredError) {
    const returnTo = `/projects/${encodeURIComponent(projectId)}/source-intake`;
    navigate(`/login?next=${encodeURIComponent(returnTo)}`);
    return 'Your session expired. Sign in again.';
  }
  return message(error);
}

export function contentIdempotencyKeyAfterFailure(
  currentKey: string,
  error: unknown,
  createKey: () => string = () => key('content'),
): string {
  return error instanceof ConfirmedApiUploadError ? createKey() : currentKey;
}

export function directUploadHttpError(status: number, body: unknown): ConfirmedApiUploadError {
  return new ConfirmedApiUploadError(errorMessage(body, `Upload returned ${String(status)}.`));
}

export function preservesScanRetryKey(error: unknown): boolean {
  return error instanceof SourceIntakeApiError && error.code === 'VERSION_CONFLICT';
}

export function SourceIntakeUploader({
  projectId,
  canMutate,
  canExtract = false,
}: {
  readonly projectId: string;
  readonly canMutate: boolean;
  readonly canExtract?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const scanRetryKeys = useRef<Map<string, string>>(new Map());
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [existing, setExisting] = useState<SourceIntakeView[]>([]);
  const [loading, setLoading] = useState(true);
  const [collectionError, setCollectionError] = useState<string | null>(null);
  const [retryingSourceIds, setRetryingSourceIds] = useState<ReadonlySet<string>>(new Set());

  const handleError = useCallback(
    (error: unknown) => sourceIntakeErrorMessage(error, projectId),
    [projectId],
  );

  const refresh = useCallback(async () => {
    try {
      setExisting(await fetchCollection(projectId));
      setCollectionError(null);
    } catch (error) {
      setCollectionError(handleError(error));
    } finally {
      setLoading(false);
    }
  }, [handleError, projectId]);

  useEffect(() => {
    const controller = new AbortController();
    void fetchCollection(projectId, controller.signal)
      .then((records) => {
        if (controller.signal.aborted) return;
        setExisting(records);
        setCollectionError(null);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setCollectionError(handleError(error));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [handleError, projectId]);

  function update(id: string, patch: Partial<QueueItem>): void {
    setQueue((current) => current.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }

  async function upload(item: QueueItem, source = item.source): Promise<void> {
    try {
      update(item.id, { phase: 'CREATING', progress: 0, message: 'Computing SHA-256 locally.' });
      const sha256 = item.sha256 ?? (await sha256Hex(item.file));
      update(item.id, { sha256, message: null });
      let intent = source;
      if (!intent) {
        update(item.id, { phase: 'CREATING', progress: 0, message: null });
        intent = await createIntent(projectId, item.file, sha256, item.intentIdempotencyKey);
        update(item.id, { source: intent });
      }
      update(item.id, { phase: 'UPLOADING', progress: 0, message: null });
      const result = await uploadBytes(
        projectId,
        intent.id,
        item.file,
        sha256,
        item.contentIdempotencyKey,
        (progress) => update(item.id, { progress }),
      );
      update(item.id, {
        phase: result.source.uploadState === 'SCANNING' ? 'SCANNING' : 'COMPLETE',
        progress: 100,
        source: result.source,
        outcome: result.outcome,
        message: result.source.quarantineReason,
      });
      await refresh();
    } catch (error) {
      update(item.id, {
        phase: 'FAILED',
        message: handleError(error),
        contentIdempotencyKey: contentIdempotencyKeyAfterFailure(item.contentIdempotencyKey, error),
      });
    }
  }

  async function addFiles(files: readonly File[]): Promise<void> {
    const items = files.map<QueueItem>((file) => ({
      id: crypto.randomUUID(),
      file,
      intentIdempotencyKey: key('intent'),
      contentIdempotencyKey: key('content'),
      sha256: null,
      phase: 'QUEUED',
      progress: 0,
      source: null,
      outcome: null,
      message:
        file.size > MAX_BYTES
          ? 'The file exceeds the 50 MiB intake limit.'
          : supported(file.name)
            ? null
            : 'Only PDF, DOCX, TXT, Markdown, CSV, and JSON are accepted.',
    }));
    setQueue((current) => [...items, ...current]);
    const eligible = items.filter((item) => item.message === null);
    let cursor = 0;
    await Promise.all(
      Array.from({ length: Math.min(MAX_CONCURRENT_UPLOADS, eligible.length) }, async () => {
        while (cursor < eligible.length) {
          const item = eligible[cursor++];
          if (item) await upload(item);
        }
      }),
    );
  }

  function choose(event: ChangeEvent<HTMLInputElement>): void {
    void addFiles(Array.from(event.target.files ?? []));
    event.target.value = '';
  }

  function drop(event: DragEvent<HTMLDivElement>): void {
    event.preventDefault();
    void addFiles(Array.from(event.dataTransfer.files));
  }

  async function retryScan(source: SourceIntakeView): Promise<void> {
    if (retryingSourceIds.has(source.id)) return;
    setRetryingSourceIds((current) => new Set(current).add(source.id));
    try {
      const idempotencyKey = scanRetryKeys.current.get(source.id) ?? key('scan');
      scanRetryKeys.current.set(source.id, idempotencyKey);
      let response: Response;
      try {
        response = await fetch(
          `${collectionPath(projectId)}/${encodeURIComponent(source.id)}/scan-retry`,
          {
            method: 'POST',
            headers: { 'idempotency-key': idempotencyKey },
          },
        );
      } catch {
        throw new AmbiguousTransportUploadError(
          'The scan retry result is unknown. Current intake state has been refreshed.',
        );
      }
      if (!response.ok) {
        const error = await responseError(response);
        if (!preservesScanRetryKey(error)) scanRetryKeys.current.delete(source.id);
        throw error;
      }
      scanRetryKeys.current.delete(source.id);
      await refresh();
    } catch (error) {
      setCollectionError(handleError(error));
      if (error instanceof AmbiguousTransportUploadError || preservesScanRetryKey(error)) {
        await refresh();
      }
    } finally {
      setRetryingSourceIds((current) => {
        const next = new Set(current);
        next.delete(source.id);
        return next;
      });
    }
  }

  return (
    <div className="grid gap-6">
      {canMutate ? (
        <section className="rounded-md border border-line bg-surface p-5">
          <div
            className="grid min-h-44 place-items-center rounded-md border border-dashed border-line bg-background p-6 text-center"
            onDragOver={(event) => event.preventDefault()}
            onDrop={drop}
          >
            <div>
              <h2 className="m-0 text-xl font-semibold">Controlled source intake</h2>
              <p className="mx-auto mb-4 mt-2 max-w-2xl text-sm text-muted">
                Drop a bounded batch here. Bytes remain quarantined until type, digest, storage, and
                malware checks complete.
              </p>
              <button
                className="min-h-10 rounded-sm bg-accent px-4 text-sm font-semibold text-background"
                onClick={() => input.current?.click()}
                type="button"
              >
                Choose source files
              </button>
              <input
                ref={input}
                accept={ACCEPT}
                className="sr-only"
                multiple
                onChange={choose}
                type="file"
              />
              <p className="mb-0 mt-3 font-mono text-[0.65rem] uppercase tracking-[0.13em] text-muted">
                PDF · DOCX · TXT · MD · CSV · JSON · 50 MiB each · 3 concurrent
              </p>
            </div>
          </div>
        </section>
      ) : (
        <section className="rounded-md border border-line bg-surface p-5" role="status">
          <h2 className="m-0 text-xl font-semibold">Controlled source intake</h2>
          <p className="mb-0 mt-2 text-sm text-muted">
            Source lineage is read-only for your current role. A document controller administrator
            must submit files or retry malware scans.
          </p>
        </section>
      )}

      {queue.length > 0 ? (
        <section aria-label="Current upload batch" className="grid gap-3">
          {queue.map((item) => (
            <article className="rounded-md border border-line bg-surface p-4" key={item.id}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="m-0 font-semibold">{item.file.name}</p>
                  <p className="m-0 mt-1 text-xs text-muted">
                    {size(item.file.size)} · {item.phase}
                  </p>
                </div>
                {canMutate && item.phase === 'FAILED' ? (
                  <button
                    className="rounded-sm border border-line px-3 py-2 text-xs"
                    onClick={() => void upload(item)}
                    type="button"
                  >
                    Retry upload
                  </button>
                ) : null}
              </div>
              <div
                aria-label={`${item.file.name} upload progress`}
                aria-valuemax={100}
                aria-valuemin={0}
                aria-valuenow={item.progress}
                className="mt-3 h-2 overflow-hidden rounded-full bg-line"
                role="progressbar"
              >
                <div
                  className="h-full bg-accent transition-[width]"
                  style={{ width: `${item.progress}%` }}
                />
              </div>
              <p aria-live="polite" className="mb-0 mt-2 text-sm text-muted">
                {item.message ?? outcomeText(item)}
              </p>
            </article>
          ))}
        </section>
      ) : null}

      <section className="rounded-md border border-line bg-surface">
        <div className="border-b border-line px-5 py-4">
          <h2 className="m-0 text-xl font-semibold">Project intake lineage</h2>
          <p className="mb-0 mt-1 text-sm text-muted">
            Reload-safe intent, upload, scan, duplicate, and failure state.
          </p>
        </div>
        {collectionError ? <p className="m-5 text-sm text-danger">{collectionError}</p> : null}
        {loading ? <p className="m-5 text-sm text-muted">Loading source intake…</p> : null}
        {!loading && existing.length === 0 ? (
          <p className="m-5 text-sm text-muted">No controlled sources have been submitted.</p>
        ) : null}
        <ul className="m-0 list-none divide-y divide-line p-0">
          {existing.map((source) => (
            <li className="grid gap-2 px-5 py-4 sm:grid-cols-[1fr_auto]" key={source.id}>
              <div>
                <p className="m-0 font-semibold">{source.fileName}</p>
                <p className="m-0 mt-1 font-mono text-[0.65rem] uppercase tracking-[0.1em] text-muted">
                  {source.status} · {source.uploadState} · scan {source.scanState}
                  {source.duplicateOfId ? ' · duplicate' : ''}
                </p>
                <p className="mb-0 mt-2 text-xs text-muted">
                  {source.sha256 ? `SHA-256 ${source.sha256}` : 'Digest pending'}
                  {source.failure ? ` · ${source.failure.code}` : ''}
                </p>
              </div>
              {canMutate &&
              (source.scanState === 'UNAVAILABLE' || source.scanState === 'FAILED') &&
              source.byteLength ? (
                <button
                  className="h-fit rounded-sm border border-line px-3 py-2 text-xs"
                  disabled={retryingSourceIds.has(source.id)}
                  onClick={() => void retryScan(source)}
                  type="button"
                >
                  {retryingSourceIds.has(source.id) ? 'Retrying\u2026' : 'Retry scan'}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      </section>

      <SourceCanonicalizationPanel
        canMutate={canMutate}
        canExtract={canExtract}
        projectId={projectId}
        sources={existing}
      />
    </div>
  );
}

async function fetchCollection(
  projectId: string,
  signal?: AbortSignal,
): Promise<SourceIntakeView[]> {
  const response = await fetch(collectionPath(projectId), {
    cache: 'no-store',
    signal: signal ?? null,
  });
  if (!response.ok) await throwResponseError(response);
  return parseSourceIntakeCollection(await response.json());
}

async function createIntent(
  projectId: string,
  file: File,
  sha256: string,
  idempotencyKey: string,
): Promise<SourceIntakeView> {
  const response = await fetch(collectionPath(projectId), {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'idempotency-key': idempotencyKey },
    body: JSON.stringify({
      fileName: file.name,
      mediaType: mediaType(file.name),
      byteLength: file.size,
      clientSha256: sha256,
      retention: { policy: 'PROJECT_LIFETIME' },
    }),
  });
  if (!response.ok) await throwResponseError(response);
  return parseSourceIntakeRecord(await response.json());
}

async function uploadBytes(
  projectId: string,
  sourceId: string,
  file: File,
  sha256: string,
  idempotencyKey: string,
  progress: (value: number) => void,
): Promise<SourceUploadResult> {
  const upload = await mintUploadCapability(projectId, sourceId, sha256, idempotencyKey);
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('PUT', upload.uploadUrl);
    request.setRequestHeader('authorization', `Bearer ${upload.capability}`);
    request.setRequestHeader('content-type', 'application/octet-stream');
    request.setRequestHeader('content-digest', contentDigestHeader(sha256));
    request.setRequestHeader('idempotency-key', idempotencyKey);
    request.upload.onprogress = (event) => {
      if (event.lengthComputable)
        progress(Math.min(99, Math.round((event.loaded / event.total) * 100)));
    };
    request.onerror = () =>
      reject(new AmbiguousTransportUploadError('The upload connection failed. Retry is safe.'));
    request.onabort = () =>
      reject(new AmbiguousTransportUploadError('The upload was interrupted. Retry is safe.'));
    request.ontimeout = () =>
      reject(new AmbiguousTransportUploadError('The upload timed out. Retry is safe.'));
    request.onload = () => {
      const body = json(request.responseText);
      if (request.status === 0) {
        reject(new AmbiguousTransportUploadError('The upload result is unknown. Retry is safe.'));
        return;
      }
      if (request.status < 200 || request.status >= 300) {
        reject(directUploadHttpError(request.status, body));
        return;
      }
      try {
        resolve(
          readBoundSourceUploadResult(body, {
            projectId,
            sourceId,
            sha256,
            byteLength: file.size,
          }),
        );
      } catch {
        reject(
          new AmbiguousTransportUploadError(
            'The upload response contract was invalid. Retry is safe.',
          ),
        );
      }
    };
    request.send(file);
  });
}

export function readBoundSourceUploadResult(
  value: unknown,
  expected: { projectId: string; sourceId: string; sha256: string; byteLength: number },
): SourceUploadResult {
  const result = parseSourceUploadResult(value);
  if (
    result.source.projectId !== expected.projectId ||
    result.source.id !== expected.sourceId ||
    result.source.declaredByteLength !== expected.byteLength ||
    result.source.byteLength !== expected.byteLength ||
    result.source.sha256 !== expected.sha256
  ) {
    throw new Error('The upload response does not match the submitted source.');
  }
  return result;
}

async function mintUploadCapability(
  projectId: string,
  sourceId: string,
  sha256: string,
  idempotencyKey: string,
): Promise<SourceUploadCapability> {
  const response = await fetch(
    `${collectionPath(projectId)}/${encodeURIComponent(sourceId)}/upload-capability`,
    {
      method: 'POST',
      cache: 'no-store',
      headers: { 'content-type': 'application/json', 'idempotency-key': idempotencyKey },
      body: JSON.stringify({ contentDigestSha256: sha256 }),
    },
  );
  if (!response.ok) await throwResponseError(response);
  return readUploadCapability(await response.json(), sourceId);
}

async function throwResponseError(response: Response): Promise<never> {
  throw await responseError(response);
}

async function responseError(response: Response): Promise<Error> {
  const body = await response.json().catch(() => null);
  if (response.status === 401) {
    return new SourceIntakeSessionExpiredError('Your session expired.');
  }
  const code =
    body && typeof body === 'object' && 'code' in body && typeof body.code === 'string'
      ? body.code
      : null;
  return new SourceIntakeApiError(
    response.status,
    code,
    errorMessage(body, `Request returned ${String(response.status)}.`),
  );
}

export function readUploadCapability(value: unknown, sourceId: string): SourceUploadCapability {
  if (!value || typeof value !== 'object') throw invalidCapabilityResponse();
  const uploadUrl = 'uploadUrl' in value ? value.uploadUrl : null;
  const capability = 'capability' in value ? value.capability : null;
  const expiresAt = 'expiresAt' in value ? value.expiresAt : null;
  if (
    typeof uploadUrl !== 'string' ||
    typeof capability !== 'string' ||
    capability.length > 4_096 ||
    !/^fo1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/u.test(capability) ||
    typeof expiresAt !== 'string' ||
    !Number.isFinite(Date.parse(expiresAt)) ||
    Date.parse(expiresAt) <= Date.now() + 5_000 ||
    Date.parse(expiresAt) > Date.now() + 330_000
  ) {
    throw invalidCapabilityResponse();
  }
  let parsed: URL;
  try {
    parsed = new URL(uploadUrl);
  } catch {
    throw invalidCapabilityResponse();
  }
  const localHttp =
    parsed.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname);
  if (
    (parsed.protocol !== 'https:' && !localHttp) ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash ||
    parsed.pathname !==
      `/api/v1/source-intake-uploads/${encodeURIComponent(sourceId).toLowerCase()}/content`
  ) {
    throw invalidCapabilityResponse();
  }
  return { uploadUrl: parsed.href, capability, expiresAt };
}

function invalidCapabilityResponse(): Error {
  return new Error('The upload service returned an invalid capability response.');
}

export async function sha256Hex(file: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function contentDigestHeader(sha256: string): string {
  if (!/^[a-f0-9]{64}$/u.test(sha256)) throw new Error('A SHA-256 digest is required.');
  const bytes = new Uint8Array(32);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(sha256.slice(index * 2, index * 2 + 2), 16);
  }
  return `sha-256=:${btoa(String.fromCharCode(...bytes))}:`;
}

function collectionPath(projectId: string): string {
  return `/api/projects/${encodeURIComponent(projectId)}/source-intake`;
}

function key(scope: string): string {
  return `source-${scope}-${crypto.randomUUID()}`;
}

function mediaType(fileName: string): string {
  const extension = fileName.split('.').pop()?.toLowerCase();
  if (extension === 'pdf') return 'application/pdf';
  if (extension === 'docx')
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (extension === 'md') return 'text/markdown';
  if (extension === 'csv') return 'text/csv';
  if (extension === 'json') return 'application/json';
  return 'text/plain';
}

function supported(fileName: string): boolean {
  return ['pdf', 'docx', 'txt', 'md', 'csv', 'json'].includes(
    fileName.split('.').pop()?.toLowerCase() ?? '',
  );
}

function size(bytes: number): string {
  return bytes < 1024 * 1024
    ? `${Math.ceil(bytes / 1024)} KiB`
    : `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

function outcomeText(item: QueueItem): string {
  if (item.phase === 'QUEUED') return 'Waiting for an upload slot.';
  if (item.phase === 'CREATING') return 'Creating a durable upload intent.';
  if (item.phase === 'UPLOADING') return 'Streaming bytes into quarantine.';
  if (item.phase === 'SCANNING') return 'Object received; malware scan is running.';
  if (item.outcome === 'DUPLICATE') return 'Duplicate detected; canonical object lineage reused.';
  if (item.outcome === 'QUARANTINED') return 'Stored in quarantine pending a successful scan.';
  return item.outcome ? `Completed: ${item.outcome}.` : '';
}

function json(value: string): unknown {
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return null;
  }
}

function errorMessage(value: unknown, fallback: string): string {
  return value &&
    typeof value === 'object' &&
    'message' in value &&
    typeof value.message === 'string'
    ? value.message
    : fallback;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : 'The source intake could not be completed.';
}
