// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { SOURCE_CANONICALIZATION_PAGE_LIMIT } from '@forgeops/shared';

import { CanonicalSourceWorkflow } from './canonical-source-workflow';
import {
  parseSourceCanonicalizationResult,
  parseSourceCanonicalizationSummaries,
  type SourceCanonicalizationSummary,
  type SourceIntakeView,
} from './source-intake-types';

type DocumentMode = 'CREATE' | 'BIND';

export type SourceCanonicalizationWrite =
  | { sourceIntakeId: string; documentRevisionId: string }
  | {
      sourceIntakeId: string;
      document: { documentNumber: string; title: string; revisionLabel: string };
    };

export interface CanonicalizationRequestIdentity {
  readonly fingerprint: string;
  readonly idempotencyKey: string;
  readonly terminalAttemptId?: string;
}

export interface AmbiguousCanonicalizationRequest {
  readonly fingerprint: string;
  readonly expectedTerminalAttemptId: string | null;
}

export function reconcilesAmbiguousCanonicalization(
  request: AmbiguousCanonicalizationRequest,
  returnedAttemptId: string,
): boolean {
  return (
    request.expectedTerminalAttemptId !== null &&
    request.expectedTerminalAttemptId === returnedAttemptId
  );
}

export class CanonicalizationTransportError extends Error {
  override readonly name = 'CanonicalizationTransportError';
}

export async function loadSourceCanonicalizationSummaries(
  projectId: string,
  sourceIntakeIds: readonly string[],
  signal?: AbortSignal,
): Promise<{ items: SourceCanonicalizationSummary[]; complete: true }> {
  const items: SourceCanonicalizationSummary[] = [];
  for (
    let offset = 0;
    offset < sourceIntakeIds.length;
    offset += SOURCE_CANONICALIZATION_PAGE_LIMIT
  ) {
    const batch = sourceIntakeIds.slice(offset, offset + SOURCE_CANONICALIZATION_PAGE_LIMIT);
    const query = new URLSearchParams({ sourceIntakeIds: batch.join(',') });
    const response = await fetch(`${canonicalizationPath(projectId)}?${query}`, {
      cache: 'no-store',
      signal: signal ?? null,
    });
    if (!response.ok) throw await canonicalizationResponseError(response);
    const collection = parseSourceCanonicalizationSummaries(await response.json());
    if (
      !collection.complete ||
      collection.items.some(
        (item) => item.projectId !== projectId || !batch.includes(item.sourceIntakeId),
      )
    ) {
      throw new CanonicalizationTransportError(
        'The requested source statuses could not be confirmed.',
      );
    }
    items.push(...collection.items);
  }
  return { items, complete: true };
}

export class CanonicalizationApiError extends Error {
  override readonly name = 'CanonicalizationApiError';

  constructor(
    readonly status: number,
    readonly code: string | null,
    message: string,
  ) {
    super(message);
  }
}

export function canonicalizationRequestIdentity(
  current: CanonicalizationRequestIdentity | undefined,
  request: SourceCanonicalizationWrite,
  createKey: () => string = () => `source-canonicalize-${crypto.randomUUID()}`,
): CanonicalizationRequestIdentity {
  const fingerprint = JSON.stringify(request);
  return current?.fingerprint === fingerprint
    ? current
    : { fingerprint, idempotencyKey: createKey() };
}

export function preservesCanonicalizationKey(error: unknown): boolean {
  if (error instanceof CanonicalizationTransportError) return true;
  if (!(error instanceof CanonicalizationApiError)) return true;
  return (
    error.status === 408 || error.status === 425 || error.status === 429 || error.status >= 500
  );
}

export function canonicalizationWriteFromForm(
  sourceIntakeId: string,
  form: FormData,
): SourceCanonicalizationWrite {
  const mode = formText(form, 'documentMode');
  if (mode === 'BIND') {
    const documentRevisionId = formText(form, 'documentRevisionId').trim();
    if (!UUID.test(documentRevisionId)) {
      throw new Error('Enter the controlled document revision UUID to bind.');
    }
    return { sourceIntakeId, documentRevisionId: documentRevisionId.toLowerCase() };
  }
  if (mode !== 'CREATE') throw new Error('Choose whether to create or bind a document revision.');

  const documentNumber = boundedText(form, 'documentNumber', 'Document number', 120);
  const title = boundedText(form, 'title', 'Document title', 300);
  const revisionLabel = boundedText(form, 'revisionLabel', 'Revision label', 60);
  return { sourceIntakeId, document: { documentNumber, title, revisionLabel } };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

export function SourceCanonicalizationPanel({
  projectId,
  canMutate,
  canExtract = false,
  sources,
}: {
  readonly projectId: string;
  readonly canMutate: boolean;
  readonly canExtract?: boolean;
  readonly sources: readonly SourceIntakeView[];
}) {
  const router = useRouter();
  const acceptedSources = useMemo(
    () =>
      sources.filter(
        (source) =>
          source.status === 'ACCEPTED' &&
          source.uploadState === 'COMPLETED' &&
          source.scanState === 'CLEAN' &&
          typeof source.sha256 === 'string',
      ),
    [sources],
  );
  const acceptedSourceIds = useMemo(
    () => acceptedSources.map(({ id }) => id).toSorted(),
    [acceptedSources],
  );
  const acceptedSourceKey = acceptedSourceIds.join(':');
  const requestIdentities = useRef<Map<string, CanonicalizationRequestIdentity>>(new Map());
  const ambiguousRequests = useRef<Map<string, AmbiguousCanonicalizationRequest>>(new Map());
  const writePending = useRef(false);
  const loadGeneration = useRef(0);
  const [summaries, setSummaries] = useState<
    Readonly<Record<string, SourceCanonicalizationSummary>>
  >({});
  const [documentModes, setDocumentModes] = useState<Readonly<Record<string, DocumentMode>>>({});
  const [pendingSourceIds, setPendingSourceIds] = useState<ReadonlySet<string>>(new Set());
  const [rowMessages, setRowMessages] = useState<Readonly<Record<string, string>>>({});
  const [loading, setLoading] = useState(acceptedSources.length > 0);
  const [reloading, setReloading] = useState(false);
  const [collectionDenied, setCollectionDenied] = useState(false);
  const [collectionError, setCollectionError] = useState<string | null>(null);
  const [knownSourceIds, setKnownSourceIds] = useState<ReadonlySet<string>>(new Set());

  const loadSummaries = useCallback(
    async (signal?: AbortSignal): Promise<void> => {
      const generation = ++loadGeneration.current;
      if (acceptedSourceIds.length === 0) {
        setSummaries({});
        setCollectionDenied(false);
        setCollectionError(null);
        setKnownSourceIds(new Set());
        return;
      }
      try {
        const collection = await loadSourceCanonicalizationSummaries(
          projectId,
          acceptedSourceIds,
          signal,
        );
        const expected = new Map(acceptedSources.map((source) => [source.id, source]));
        const next: Record<string, SourceCanonicalizationSummary> = {};
        const reconciledIds: string[] = [];
        for (const value of collection.items) {
          const source = expected.get(value.sourceIntakeId);
          if (
            !source ||
            value.projectId !== projectId ||
            value.originalSourceFileSha256 !== source.sha256 ||
            next[value.sourceIntakeId]
          ) {
            throw new CanonicalizationTransportError(
              'The canonicalization summary response was not bound to this project intake.',
            );
          }
          next[value.sourceIntakeId] = value;
          const ambiguous = ambiguousRequests.current.get(value.sourceIntakeId);
          if (ambiguous && reconcilesAmbiguousCanonicalization(ambiguous, value.id)) {
            reconciledIds.push(value.sourceIntakeId);
          }
        }
        if (generation !== loadGeneration.current) return;
        for (const sourceId of reconciledIds) ambiguousRequests.current.delete(sourceId);
        setSummaries((current) => (collection.complete ? next : { ...current, ...next }));
        setCollectionDenied(false);
        setCollectionError(null);
        setKnownSourceIds(() => {
          const known = new Set<string>();
          for (const sourceId of Object.keys(next)) {
            if (!ambiguousRequests.current.has(sourceId)) known.add(sourceId);
          }
          if (collection.complete) {
            for (const sourceId of acceptedSourceIds) {
              if (!ambiguousRequests.current.has(sourceId)) known.add(sourceId);
            }
          }
          return known;
        });
        if (reconciledIds.length > 0) {
          setRowMessages((current) => {
            const updated = { ...current };
            for (const sourceId of reconciledIds) {
              updated[sourceId] = 'The previously unknown canonicalization outcome was reconciled.';
            }
            return updated;
          });
        }
      } catch (error) {
        if (signal?.aborted || generation !== loadGeneration.current) return;
        setCollectionDenied(error instanceof CanonicalizationApiError && error.status === 403);
        setCollectionError(canonicalizationMessage(error, projectId, router.push));
      }
    },
    [acceptedSourceIds, acceptedSources, projectId, router],
  );

  useEffect(() => {
    const controller = new AbortController();
    setLoading(acceptedSourceIds.length > 0);
    void loadSummaries(controller.signal).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [acceptedSourceKey, acceptedSourceIds.length, loadSummaries]);

  const hasPendingOperation = Object.values(summaries).some(
    (summary) => summary.state === 'PENDING',
  );
  useEffect(() => {
    if (!hasPendingOperation) return;
    const interval = setInterval(() => {
      if (!writePending.current) void loadSummaries();
    }, 5_000);
    return () => clearInterval(interval);
  }, [hasPendingOperation, loadSummaries]);

  async function reload(): Promise<void> {
    setReloading(true);
    await loadSummaries();
    setReloading(false);
  }

  async function submit(
    source: SourceIntakeView,
    event: FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault();
    if (writePending.current) return;

    let write: SourceCanonicalizationWrite;
    try {
      write = canonicalizationWriteFromForm(source.id, new FormData(event.currentTarget));
    } catch (error) {
      setRowMessages((current) => ({ ...current, [source.id]: errorMessage(error) }));
      return;
    }

    const fingerprint = JSON.stringify(write);
    const unresolved = ambiguousRequests.current.get(source.id);
    if (unresolved && unresolved.fingerprint !== fingerprint) {
      setRowMessages((current) => ({
        ...current,
        [source.id]:
          'The prior outcome is unknown. Replay the exact unchanged request before changing document metadata.',
      }));
      return;
    }

    if (
      !unresolved &&
      ['QUARANTINED', 'RETRYABLE', 'FAILED'].includes(summaries[source.id]?.state ?? '')
    ) {
      requestIdentities.current.delete(source.id);
    }
    const identity = canonicalizationRequestIdentity(
      requestIdentities.current.get(source.id),
      write,
    );
    const pendingProof =
      unresolved ??
      ({
        fingerprint: identity.fingerprint,
        expectedTerminalAttemptId: identity.terminalAttemptId ?? null,
      } satisfies AmbiguousCanonicalizationRequest);
    requestIdentities.current.set(source.id, identity);
    writePending.current = true;
    setPendingSourceIds((current) => new Set(current).add(source.id));
    setRowMessages((current) => ({ ...current, [source.id]: '' }));

    try {
      let response: Response;
      try {
        response = await fetch(canonicalizationPath(projectId), {
          method: 'POST',
          cache: 'no-store',
          headers: {
            'content-type': 'application/json',
            'idempotency-key': identity.idempotencyKey,
          },
          body: identity.fingerprint,
        });
      } catch {
        throw new CanonicalizationTransportError(
          'The canonicalization result is unknown. The exact request can be replayed safely.',
        );
      }
      if (!response.ok) throw await canonicalizationResponseError(response);

      let result;
      try {
        result = parseSourceCanonicalizationResult(await response.json());
      } catch {
        throw new CanonicalizationTransportError(
          'The server response was incomplete. The exact request can be replayed safely.',
        );
      }
      if (
        result.attempt.projectId !== projectId ||
        result.attempt.sourceIntakeId !== source.id ||
        result.attempt.originalSourceFileSha256 !== source.sha256
      ) {
        throw new CanonicalizationTransportError(
          'The server response did not match the selected source. The exact request can be replayed safely.',
        );
      }
      loadGeneration.current += 1;
      ambiguousRequests.current.delete(source.id);
      requestIdentities.current.set(source.id, {
        ...identity,
        terminalAttemptId: result.attempt.id,
      });
      if (['QUARANTINED', 'RETRYABLE', 'FAILED'].includes(result.attempt.state)) {
        // A confirmed failed attempt is immutable. An explicit retry gets a new key.
        requestIdentities.current.delete(source.id);
      }
      setSummaries((current) => ({ ...current, [source.id]: result.attempt }));
      setKnownSourceIds((current) => new Set(current).add(source.id));
      setRowMessages((current) => ({
        ...current,
        [source.id]:
          result.outcome === 'REPLAYED'
            ? 'Exact request replayed; no duplicate document revision was created.'
            : canonicalizationStateMessage(result.attempt),
      }));
    } catch (error) {
      const preserveKey = preservesCanonicalizationKey(error);
      if (!preserveKey) {
        requestIdentities.current.delete(source.id);
        ambiguousRequests.current.delete(source.id);
      }
      if (error instanceof CanonicalizationApiError && error.status === 403) {
        setCollectionDenied(true);
      }
      const message = canonicalizationMessage(error, projectId, router.push);
      setRowMessages((current) => ({ ...current, [source.id]: message }));
      if (preserveKey) {
        ambiguousRequests.current.set(source.id, pendingProof);
        setKnownSourceIds((current) => {
          const next = new Set(current);
          next.delete(source.id);
          return next;
        });
        await loadSummaries();
      } else if (
        !(error instanceof CanonicalizationApiError) ||
        (error.status !== 401 && error.status !== 403)
      ) {
        await loadSummaries();
      }
    } finally {
      writePending.current = false;
      setPendingSourceIds((current) => {
        const next = new Set(current);
        next.delete(source.id);
        return next;
      });
    }
  }

  return (
    <section
      className="rounded-md border border-line bg-surface"
      aria-labelledby="canonicalization-heading"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4">
        <div>
          <h2 className="m-0 text-xl font-semibold" id="canonicalization-heading">
            Canonical source control
          </h2>
          <p className="mb-0 mt-1 text-sm text-muted">
            Reload-safe canonicalization status and controlled document-revision binding.
          </p>
        </div>
        <button
          className="min-h-10 rounded-sm border border-line px-3 py-2 text-xs"
          disabled={loading || reloading || pendingSourceIds.size > 0}
          onClick={() => void reload()}
          type="button"
        >
          {reloading ? 'Reloading\u2026' : 'Reload status'}
        </button>
      </div>

      {loading ? (
        <p className="m-5 text-sm text-muted" role="status">
          Loading canonicalization status…
        </p>
      ) : null}
      {collectionError ? (
        <p className="m-5 text-sm text-danger" role="alert">
          {collectionDenied
            ? 'Canonicalization status is unavailable for your current role.'
            : collectionError}
        </p>
      ) : null}
      {!loading && acceptedSources.length === 0 ? (
        <p className="m-5 text-sm text-muted">
          No accepted sources are ready for canonicalization.
        </p>
      ) : null}

      <ul className="m-0 list-none divide-y divide-line p-0">
        {acceptedSources.map((source) => {
          const summary = summaries[source.id];
          const pending = pendingSourceIds.has(source.id);
          const controlsDisabled =
            loading ||
            reloading ||
            pendingSourceIds.size > 0 ||
            summary?.state === 'PENDING' ||
            (!knownSourceIds.has(source.id) && !ambiguousRequests.current.has(source.id));
          const mode = documentModes[source.id] ?? 'CREATE';
          return (
            <li
              className="grid gap-4 px-5 py-4 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,28rem)]"
              key={source.id}
            >
              <div>
                <p className="m-0 font-semibold">{source.fileName}</p>
                <CanonicalizationStatus known={knownSourceIds.has(source.id)} summary={summary} />
                {rowMessages[source.id] ? (
                  <p className="mb-0 mt-2 text-sm text-muted" role="status">
                    {rowMessages[source.id]}
                  </p>
                ) : null}
              </div>

              {summary?.artifact ? (
                <CanonicalSourceWorkflow
                  artifact={summary.artifact}
                  canMutate={canMutate}
                  canExtract={canExtract}
                  onChanged={reload}
                />
              ) : canMutate && !collectionDenied ? (
                <form className="grid gap-3" onSubmit={(event) => void submit(source, event)}>
                  <label
                    className="grid gap-1 text-xs font-semibold"
                    htmlFor={`document-mode-${source.id}`}
                  >
                    Document revision action
                    <select
                      className="min-h-10 rounded-sm border border-line bg-background px-3 text-sm font-normal"
                      disabled={controlsDisabled}
                      id={`document-mode-${source.id}`}
                      name="documentMode"
                      onChange={(event) =>
                        setDocumentModes((current) => ({
                          ...current,
                          [source.id]: event.target.value as DocumentMode,
                        }))
                      }
                      value={mode}
                    >
                      <option value="CREATE">Create controlled revision</option>
                      <option value="BIND">Bind existing revision</option>
                    </select>
                  </label>

                  {mode === 'CREATE' ? (
                    <CreateDocumentFields disabled={controlsDisabled} sourceId={source.id} />
                  ) : (
                    <label
                      className="grid gap-1 text-xs font-semibold"
                      htmlFor={`revision-id-${source.id}`}
                    >
                      Document revision UUID
                      <input
                        className="min-h-10 rounded-sm border border-line bg-background px-3 text-sm font-normal"
                        disabled={controlsDisabled}
                        id={`revision-id-${source.id}`}
                        name="documentRevisionId"
                        placeholder="00000000-0000-7000-8000-000000000000"
                        required
                      />
                    </label>
                  )}

                  <button
                    className="min-h-10 rounded-sm bg-accent px-4 text-sm font-semibold text-background disabled:opacity-60"
                    disabled={controlsDisabled}
                    type="submit"
                  >
                    {pending
                      ? 'Canonicalizing\u2026'
                      : summary && summary.state !== 'PENDING'
                        ? 'Retry canonicalization as a new attempt'
                        : mode === 'CREATE'
                          ? 'Create revision and canonicalize'
                          : 'Bind revision and canonicalize'}
                  </button>
                </form>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function CanonicalizationStatus({
  known,
  summary,
}: {
  readonly known: boolean;
  readonly summary: SourceCanonicalizationSummary | undefined;
}) {
  if (!known) {
    return <p className="mb-0 mt-2 text-sm text-muted">Canonicalization status pending.</p>;
  }
  if (!summary) {
    return <p className="mb-0 mt-2 text-sm text-muted">Not canonicalized.</p>;
  }
  const documentRevision = summary.artifact?.documentRevision;
  return (
    <div className="mt-2 text-sm" role="status">
      <p
        className={
          ['QUARANTINED', 'FAILED'].includes(summary.state) ? 'm-0 text-danger' : 'm-0 text-muted'
        }
      >
        {canonicalizationStateMessage(summary)}
      </p>
      {documentRevision ? (
        <>
          <p className="mb-0 mt-1 text-muted">
            {documentRevision.documentNumber} — {documentRevision.title}
          </p>
          <p className="mb-0 mt-1 font-mono text-[0.65rem] uppercase tracking-[0.1em] text-muted">
            Revision {documentRevision.revisionLabel} · {documentRevision.state} ·{' '}
            {documentRevision.id}
          </p>
        </>
      ) : null}
    </div>
  );
}

export function canonicalizationStateMessage(summary: SourceCanonicalizationSummary): string {
  switch (summary.state) {
    case 'PENDING':
      return 'Canonicalization pending. The operation is durable; status can be reloaded.';
    case 'SUCCEEDED':
      return 'Canonicalization succeeded';
    case 'QUARANTINED':
      return `Quarantined · ${summary.failureCode}. Resolve the typed source or parser issue before retrying.`;
    case 'RETRYABLE':
      return `Retryable · ${summary.failureCode}. An explicit retry creates a new immutable attempt.`;
    case 'FAILED':
      return `Failed · ${summary.failureCode}. Review the failure before requesting another attempt.`;
  }
}

function CreateDocumentFields({ disabled, sourceId }: { disabled: boolean; sourceId: string }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="grid gap-1 text-xs font-semibold" htmlFor={`document-number-${sourceId}`}>
        Document number
        <input
          className="min-h-10 rounded-sm border border-line bg-background px-3 text-sm font-normal"
          disabled={disabled}
          id={`document-number-${sourceId}`}
          maxLength={120}
          name="documentNumber"
          required
        />
      </label>
      <label className="grid gap-1 text-xs font-semibold" htmlFor={`revision-label-${sourceId}`}>
        Revision label
        <input
          className="min-h-10 rounded-sm border border-line bg-background px-3 text-sm font-normal"
          disabled={disabled}
          id={`revision-label-${sourceId}`}
          maxLength={60}
          name="revisionLabel"
          required
        />
      </label>
      <label
        className="grid gap-1 text-xs font-semibold sm:col-span-2"
        htmlFor={`document-title-${sourceId}`}
      >
        Document title
        <input
          className="min-h-10 rounded-sm border border-line bg-background px-3 text-sm font-normal"
          disabled={disabled}
          id={`document-title-${sourceId}`}
          maxLength={300}
          name="title"
          required
        />
      </label>
    </div>
  );
}

async function canonicalizationResponseError(
  response: Response,
): Promise<CanonicalizationApiError> {
  const value = await response.json().catch(() => null);
  const code =
    value && typeof value === 'object' && 'code' in value && typeof value.code === 'string'
      ? value.code
      : null;
  return new CanonicalizationApiError(
    response.status,
    code,
    value && typeof value === 'object' && 'message' in value && typeof value.message === 'string'
      ? value.message
      : `Canonicalization returned ${String(response.status)}.`,
  );
}

export function canonicalizationMessage(
  error: unknown,
  projectId: string,
  navigate: (href: string) => void,
): string {
  if (error instanceof CanonicalizationApiError && error.status === 401) {
    navigate(
      `/login?next=${encodeURIComponent(`/projects/${encodeURIComponent(projectId)}/source-intake`)}`,
    );
    return 'Your session expired. Sign in again.';
  }
  if (error instanceof CanonicalizationApiError && error.status === 403) {
    return 'Your current role cannot change controlled document revisions.';
  }
  return errorMessage(error);
}

function canonicalizationPath(projectId: string): string {
  return `/api/projects/${encodeURIComponent(projectId)}/source-intake/canonicalizations`;
}

function boundedText(form: FormData, key: string, label: string, maximum: number): string {
  const value = formText(form, key).trim();
  if (value.length === 0 || value.length > maximum) {
    throw new Error(`${label} must contain between 1 and ${String(maximum)} characters.`);
  }
  return value;
}

function formText(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === 'string' ? value : '';
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Canonicalization could not be completed.';
}
