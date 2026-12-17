// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import {
  ApiErrorSchema,
  BuildInitiationCreateRequestSchema,
  BuildInitiationDraftSchema,
  BuildMutationIdempotencyKeySchema,
  type BuildInitiationCreateRequest,
  type BuildInitiationDraft,
  type Program,
} from '@forgeops/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';

const fieldClass =
  'min-h-11 rounded-sm border border-line bg-background px-3 text-sm text-foreground';
const labelClass = 'font-mono text-[0.66rem] uppercase tracking-[0.16em] text-muted';
const CREATE_ENDPOINT = '/api/build-initiations';
const CREATE_KEY_STORAGE_PREFIX = 'forgeops:build02:create:v1';
const SHA_256_HEX = /^[a-f0-9]{64}$/u;

export class BuildInitiationStartApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null,
    message: string,
    readonly details: Readonly<Record<string, unknown>> | undefined = undefined,
    readonly correlationId: string | null = null,
  ) {
    super(message);
    this.name = 'BuildInitiationStartApiError';
  }
}

export class BuildInitiationStartTransportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BuildInitiationStartTransportError';
  }
}

interface CreateDependencies {
  fetchImpl?: typeof fetch;
  keyStore?: BuildInitiationCreateIdempotencyKeyStore;
  responseBinding: BuildInitiationResponseBinding;
}

interface BuildInitiationResponseBinding {
  organizationId: string;
  personId: string;
}

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface BuildInitiationCreateIdempotencyKeyStore {
  keyFor(requestFingerprint: string, initialKey: string): string;
  clear(requestFingerprint: string): void;
}

export function createBuildInitiationCreateIdempotencyKeyStore(
  options: {
    storage?: StorageLike | null;
    idFactory?: () => string;
  } = {},
): BuildInitiationCreateIdempotencyKeyStore {
  const storage = options.storage === undefined ? defaultSessionStorage() : options.storage;
  const idFactory = options.idFactory ?? (() => globalThis.crypto.randomUUID());
  const memory = new Map<string, string>();
  let initialKeyConsumed = false;

  return {
    keyFor(requestFingerprint, initialKey) {
      if (!SHA_256_HEX.test(requestFingerprint)) {
        throw new Error('BUILD-02 create request fingerprints must be SHA-256 hex digests.');
      }

      const cached = memory.get(requestFingerprint);
      if (cached) return cached;

      const storageKey = createKeyStorageKey(requestFingerprint);
      const persisted = safeStorageRead(storage, storageKey);
      const parsedPersistedKey = BuildMutationIdempotencyKeySchema.safeParse(persisted);
      if (parsedPersistedKey.success) {
        memory.set(requestFingerprint, parsedPersistedKey.data);
        return parsedPersistedKey.data;
      }

      const parsedInitialKey = BuildMutationIdempotencyKeySchema.safeParse(initialKey);
      const candidate =
        !initialKeyConsumed && parsedInitialKey.success ? parsedInitialKey.data : undefined;
      initialKeyConsumed = true;
      const key = candidate ?? `build02-create-${idFactory()}`;
      memory.set(requestFingerprint, key);
      safeStorageWrite(storage, storageKey, key);
      return key;
    },
    clear(requestFingerprint) {
      memory.delete(requestFingerprint);
      safeStorageRemove(storage, createKeyStorageKey(requestFingerprint));
    },
  };
}

export async function buildInitiationCreateCanonicalRequestDigest(
  request: BuildInitiationCreateRequest,
): Promise<string> {
  const parsed = BuildInitiationCreateRequestSchema.parse(request);
  const bytes = new TextEncoder().encode(
    canonicalJson({ body: parsed, method: 'POST', path: CREATE_ENDPOINT }),
  );
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function createBuildInitiationDraft(
  request: BuildInitiationCreateRequest,
  idempotencyKey: string,
  dependencies: CreateDependencies,
): Promise<BuildInitiationDraft> {
  const parsed = BuildInitiationCreateRequestSchema.parse(request);
  const requestFingerprint = await buildInitiationCreateCanonicalRequestDigest(parsed);
  const keyStore =
    dependencies.keyStore ?? createBuildInitiationCreateIdempotencyKeyStore({ storage: null });
  const requestKey = keyStore.keyFor(requestFingerprint, idempotencyKey);
  let response: Response;
  try {
    response = await (dependencies.fetchImpl ?? fetch)(CREATE_ENDPOINT, {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {
        'content-type': 'application/json',
        'idempotency-key': requestKey,
      },
      body: JSON.stringify(parsed),
    });
  } catch {
    throw new BuildInitiationStartTransportError(
      'The start request was interrupted. Retry the unchanged form to reuse the same request key.',
    );
  }

  const body = await response.json().catch(() => null);
  if (response.status === 401) {
    throwStartApiResponse(response, body);
  }
  if (
    response.status === 408 ||
    response.status === 425 ||
    response.status === 429 ||
    response.status >= 500
  ) {
    throw new BuildInitiationStartTransportError(
      `ForgeOps returned ${String(response.status)} before confirming the start. Retry the unchanged form to reuse the same request key.`,
    );
  }
  if (!response.ok) {
    keyStore.clear(requestFingerprint);
    throwStartApiResponse(response, body);
  }
  const draft = BuildInitiationDraftSchema.safeParse(body);
  if (
    !draft.success ||
    !createConfirmationMatchesRequest(draft.data, parsed, dependencies.responseBinding)
  ) {
    throw new BuildInitiationStartTransportError(
      'ForgeOps returned an invalid start confirmation. Retry the unchanged form to reuse the same request key.',
    );
  }
  keyStore.clear(requestFingerprint);
  return draft.data;
}

export function buildInitiationsLoginHref(): string {
  return `/login?next=${encodeURIComponent('/projects/builds')}`;
}

export function buildInitiationFormRequest(formData: FormData): BuildInitiationCreateRequest {
  const criticality = value(formData, 'criticality');
  return BuildInitiationCreateRequestSchema.parse({
    scope: {
      programId: value(formData, 'programId'),
      projectName: nullable(value(formData, 'projectName')),
      projectDescription: nullable(value(formData, 'projectDescription')),
      customerReference: nullable(value(formData, 'customerReference')),
      contractReference: nullable(value(formData, 'contractReference')),
      intendedUse: nullable(value(formData, 'intendedUse')),
      criticality: criticality === '' ? null : criticality,
    },
    explicitUnknowns: [],
  });
}

export function BuildInitiationStartForm({
  programs,
  initialIdempotencyKey,
  principalOrganizationId,
  principalPersonId,
}: {
  readonly programs: ReadonlyArray<Pick<Program, 'id' | 'name'>>;
  readonly initialIdempotencyKey: string;
  readonly principalOrganizationId: string;
  readonly principalPersonId: string;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [reauthenticationRequired, setReauthenticationRequired] = useState(false);
  const keyStore = useRef<BuildInitiationCreateIdempotencyKeyStore | null>(null);
  keyStore.current ??= createBuildInitiationCreateIdempotencyKeyStore();
  const inFlight = useRef(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    inFlight.current = true;
    const formData = new FormData(event.currentTarget);
    setPending(true);
    setMessage('');
    setReauthenticationRequired(false);
    try {
      const draft = await createBuildInitiationDraft(
        buildInitiationFormRequest(formData),
        initialIdempotencyKey,
        {
          keyStore: keyStore.current!,
          responseBinding: {
            organizationId: principalOrganizationId,
            personId: principalPersonId,
          },
        },
      );
      router.push(`/projects/builds/${encodeURIComponent(draft.id)}`);
    } catch (error) {
      if (error instanceof BuildInitiationStartApiError && error.status === 401) {
        setReauthenticationRequired(true);
      }
      setMessage(
        error instanceof BuildInitiationStartApiError ||
          error instanceof BuildInitiationStartTransportError
          ? buildInitiationStartErrorMessage(error)
          : 'Review the BUILD-02 scope fields and try again.',
      );
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  return (
    <section
      aria-labelledby="start-build-heading"
      className="rounded-md border border-line bg-surface p-5"
    >
      <p className="m-0 font-mono text-[0.65rem] uppercase tracking-[0.15em] text-accent">
        BUILD-02 controlled build intake
      </p>
      <h2 className="mb-2 mt-2 text-2xl font-semibold" id="start-build-heading">
        Start build initiation
      </h2>
      <p className="mb-5 mt-0 text-sm text-muted">
        Creates a resumable draft only. Validation and saving do not release a build.
      </p>
      {programs.length === 0 ? (
        <div className="grid gap-2 text-sm">
          <p className="m-0 text-warning">
            An active program is required before a build initiation can start.
          </p>
          <Link className="font-semibold text-accent hover:underline" href="/projects">
            Open program and project setup
          </Link>
        </div>
      ) : (
        <form aria-busy={pending} className="grid gap-4 lg:grid-cols-2" onSubmit={submit}>
          <fieldset className="contents" disabled={pending}>
            <legend className="sr-only">Initial build scope</legend>
            <label className="grid gap-2">
              <span className={labelClass}>Program</span>
              <select className={fieldClass} defaultValue="" name="programId" required>
                <option value="">Select an active program</option>
                {programs.map((program) => (
                  <option key={program.id} value={program.id}>
                    {program.name}
                  </option>
                ))}
              </select>
            </label>
            <Field label="Project name" maxLength={160} name="projectName" />
            <Field label="Project description" maxLength={500} name="projectDescription" />
            <Field label="Customer reference" maxLength={200} name="customerReference" />
            <Field label="Contract reference" maxLength={200} name="contractReference" />
            <Field label="Intended use" maxLength={500} name="intendedUse" />
            <label className="grid gap-2">
              <span className={labelClass}>Criticality</span>
              <select className={fieldClass} defaultValue="" name="criticality">
                <option value="">Not known yet</option>
                <option value="LOW">Low</option>
                <option value="MEDIUM">Medium</option>
                <option value="HIGH">High</option>
                <option value="MISSION_CRITICAL">Mission critical</option>
              </select>
            </label>
            <div className="grid content-end gap-2">
              <button
                className="min-h-11 rounded-sm bg-accent px-4 font-semibold text-[#08100e] disabled:cursor-not-allowed disabled:opacity-50"
                disabled={pending}
                type="submit"
              >
                {pending ? 'Starting draft…' : 'Start resumable draft'}
              </button>
              <p aria-live="polite" className="m-0 min-h-5 text-sm text-warning">
                {message}
              </p>
              {reauthenticationRequired ? (
                <a
                  className="text-sm font-semibold text-accent hover:underline"
                  href={buildInitiationsLoginHref()}
                  rel="noreferrer"
                  target="_blank"
                >
                  Reauthenticate in a new tab, then retry this unchanged form
                </a>
              ) : null}
            </div>
          </fieldset>
        </form>
      )}
    </section>
  );
}

function Field({ label, maxLength, name }: { label: string; maxLength: number; name: string }) {
  return (
    <label className="grid gap-2">
      <span className={labelClass}>{label}</span>
      <input className={fieldClass} maxLength={maxLength} name={name} type="text" />
    </label>
  );
}

function value(formData: FormData, name: string): string {
  const entry = formData.get(name);
  return typeof entry === 'string' ? entry.trim() : '';
}

function nullable(text: string): string | null {
  return text === '' ? null : text;
}

function throwStartApiResponse(response: Response, body: unknown): never {
  const error = ApiErrorSchema.safeParse(body);
  throw new BuildInitiationStartApiError(
    response.status,
    error.success ? error.data.code : null,
    error.success && response.status < 500
      ? error.data.message
      : `ForgeOps could not start the draft (${String(response.status)}).`,
    error.success ? error.data.details : undefined,
    error.success ? error.data.correlationId : null,
  );
}

function buildInitiationStartErrorMessage(
  error: BuildInitiationStartApiError | BuildInitiationStartTransportError,
): string {
  return error instanceof BuildInitiationStartApiError && error.correlationId
    ? `${error.message} Reference ${error.correlationId}.`
    : error.message;
}

function createConfirmationMatchesRequest(
  draft: BuildInitiationDraft,
  request: BuildInitiationCreateRequest,
  responseBinding: BuildInitiationResponseBinding,
): boolean {
  return (
    draft.organizationId === responseBinding.organizationId &&
    draft.createdByPersonId === responseBinding.personId &&
    draft.updatedByPersonId === responseBinding.personId &&
    draft.state === 'DRAFT' &&
    draft.version === 1 &&
    draft.currentStep === 'SCOPE' &&
    draft.releasedAt === null &&
    draft.programId === request.scope.programId &&
    canonicalJson(draft.sections.scope) === canonicalJson(request.scope) &&
    canonicalJson(draft.explicitUnknowns) === canonicalJson(request.explicitUnknowns) &&
    draft.sections.product === null &&
    draft.sections.controls === null &&
    draft.sections.team === null &&
    draft.sections.sources === null &&
    draft.sections.process === null &&
    draft.sections.quality === null &&
    draft.sections.reviewRelease === null
  );
}

function createKeyStorageKey(requestFingerprint: string): string {
  return `${CREATE_KEY_STORAGE_PREFIX}:${requestFingerprint}`;
}

function defaultSessionStorage(): StorageLike | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

function safeStorageRead(storage: StorageLike | null, key: string): string | null {
  if (!storage) return null;
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function safeStorageWrite(storage: StorageLike | null, key: string, value: string): void {
  if (!storage) return;
  try {
    storage.setItem(key, value);
  } catch {
    // The mounted form still retains the retry identity in memory.
  }
}

function safeStorageRemove(storage: StorageLike | null, key: string): void {
  if (!storage) return;
  try {
    storage.removeItem(key);
  } catch {
    // A stale entry contains only an opaque key and its request digest.
  }
}

function canonicalJson(value: unknown): string {
  if (value === null) return 'null';
  if (typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number') {
    if (!Number.isFinite(value))
      throw new Error('Canonical JSON cannot encode a non-finite number.');
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
      .join(',')}}`;
  }
  throw new Error('Canonical JSON cannot encode this value.');
}
