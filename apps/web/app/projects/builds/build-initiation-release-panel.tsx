// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import {
  ApiErrorSchema,
  BuildMutationIdempotencyKeySchema,
  type BuildInitiationDraft,
} from '@forgeops/shared';
import Link from 'next/link';
import { useEffect, useRef, useState, type RefObject } from 'react';

import {
  BrowserBuildInitiationReleaseRequestSchema,
  BrowserReleasedBuildReceiptSchema,
  type BrowserBuildCompletenessReport,
  type BrowserReleasedBuildReceipt,
} from '../../../lib/build-initiations-api-contract';

const secondaryButtonClass =
  'min-h-11 rounded-sm border border-line px-4 text-sm font-semibold hover:border-accent disabled:cursor-not-allowed disabled:opacity-50';
const primaryButtonClass =
  'min-h-11 rounded-sm bg-accent px-4 text-sm font-semibold text-[#08100e] disabled:cursor-not-allowed disabled:opacity-50';

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

interface RememberedReleaseIdentity {
  contractVersion: 1;
  fingerprint: string;
  idempotencyKey: string;
}

export interface BuildReleaseIdempotencyKeyStore {
  keyFor(draftId: string, version: number, requestFingerprint: string): string;
  clear(draftId: string, requestFingerprint: string): void;
}

interface ReleaseBuildDependencies {
  fetchImpl?: typeof fetch;
  keyStore?: BuildReleaseIdempotencyKeyStore;
  responseBinding: {
    organizationId: string;
    personId: string;
  };
}

export class BuildReleaseApiError extends Error {
  override readonly name = 'BuildReleaseApiError';

  constructor(
    readonly status: number,
    readonly code: string | null,
    message: string,
  ) {
    super(message);
  }
}

export class BuildReleaseAmbiguousError extends Error {
  override readonly name = 'BuildReleaseAmbiguousError';
}

export class BuildReleaseSessionExpiredError extends Error {
  override readonly name = 'BuildReleaseSessionExpiredError';

  constructor(
    readonly loginHref: string,
    message: string,
  ) {
    super(message);
  }
}

export function buildInitiationReleaseEndpoint(draftId: string): string {
  return `/api/build-initiations/${encodeURIComponent(draftId)}/release`;
}

export function buildInitiationReleaseLoginHref(draftId: string): string {
  const returnTo = `/projects/builds/${encodeURIComponent(draftId)}`;
  return `/login?next=${encodeURIComponent(returnTo)}`;
}

export function createBuildReleaseIdempotencyKeyStore(options?: {
  storage?: StorageLike;
  idFactory?: () => string;
}): BuildReleaseIdempotencyKeyStore {
  const memory = new Map<string, RememberedReleaseIdentity>();
  const idFactory = options?.idFactory ?? (() => globalThis.crypto.randomUUID());

  function storage(): StorageLike | null {
    if (options?.storage) return options.storage;
    if (typeof window === 'undefined') return null;
    try {
      return window.sessionStorage;
    } catch {
      return null;
    }
  }

  function identityKey(draftId: string): string {
    return `forgeops:build02:release:${draftId}`;
  }

  return {
    keyFor(draftId, version, requestFingerprint) {
      if (!/^[a-f0-9]{64}$/u.test(requestFingerprint)) {
        throw new Error('A canonical SHA-256 release fingerprint is required.');
      }
      const identity = identityKey(draftId);
      const remembered = memory.get(identity) ?? readRememberedIdentity(storage(), identity);
      if (remembered?.fingerprint === requestFingerprint) {
        memory.set(identity, remembered);
        return remembered.idempotencyKey;
      }

      const created = {
        contractVersion: 1 as const,
        fingerprint: requestFingerprint,
        idempotencyKey: BuildMutationIdempotencyKeySchema.parse(
          `build02-release-${String(version)}-${idFactory()}`,
        ),
      };
      memory.set(identity, created);
      safeStorageWrite(storage(), identity, JSON.stringify(created));
      return created.idempotencyKey;
    },
    clear(draftId, requestFingerprint) {
      const identity = identityKey(draftId);
      const remembered = memory.get(identity) ?? readRememberedIdentity(storage(), identity);
      if (remembered?.fingerprint !== requestFingerprint) return;
      memory.delete(identity);
      safeStorageRemove(storage(), identity);
    },
  };
}

export async function releaseBuildInitiation(
  draft: BuildInitiationDraft,
  report: BrowserBuildCompletenessReport,
  dependencies: ReleaseBuildDependencies,
): Promise<BrowserReleasedBuildReceipt> {
  const acknowledgedUnknownPaths = draft.sections.reviewRelease?.acknowledgedUnknownPaths ?? [];
  const declaredUnknownPaths = new Set(draft.explicitUnknowns.map(({ path }) => path));
  if (
    draft.state !== 'DRAFT' ||
    !report.readyForRelease ||
    !report.releaseAuthorized ||
    report.buildInitiationId !== draft.id ||
    report.organizationId !== draft.organizationId ||
    report.organizationId !== dependencies.responseBinding.organizationId ||
    report.programId !== draft.programId ||
    report.validatedVersion !== draft.version ||
    report.validatedByPersonId !== dependencies.responseBinding.personId ||
    report.explicitUnknownCount !== draft.explicitUnknowns.length ||
    canonicalJson(report.acknowledgedUnknownPaths) !== canonicalJson(acknowledgedUnknownPaths) ||
    acknowledgedUnknownPaths.length !== declaredUnknownPaths.size ||
    acknowledgedUnknownPaths.some((path) => !declaredUnknownPaths.has(path))
  ) {
    throw new BuildReleaseApiError(
      422,
      'RELEASE_READINESS_REQUIRED',
      'Validate this exact saved draft before releasing it.',
    );
  }

  const endpoint = buildInitiationReleaseEndpoint(draft.id);
  const request = BrowserBuildInitiationReleaseRequestSchema.parse({
    contractVersion: 1,
    expectedVersion: draft.version,
    draftDigestSha256: report.draftDigestSha256,
    validationDigestSha256: report.validationDigestSha256,
    acknowledgedUnknownPaths,
  });
  const requestFingerprint = await canonicalReleaseRequestDigest({
    body: request,
    method: 'POST',
    path: endpoint,
    organizationId: dependencies.responseBinding.organizationId,
    personId: dependencies.responseBinding.personId,
  });
  const keyStore = dependencies.keyStore ?? createBuildReleaseIdempotencyKeyStore();
  const idempotencyKey = keyStore.keyFor(draft.id, draft.version, requestFingerprint);
  const fetchImpl = dependencies.fetchImpl ?? fetch;
  let response: Response;

  try {
    response = await fetchImpl(endpoint, {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {
        'content-type': 'application/json',
        'idempotency-key': idempotencyKey,
      },
      body: JSON.stringify(request),
    });
  } catch {
    throw new BuildReleaseAmbiguousError(
      'The release connection ended before ForgeOps confirmed the outcome. Retry to reuse the exact release identity.',
    );
  }

  const body = await response.json().catch(() => null);
  if (response.status === 401) {
    throw new BuildReleaseSessionExpiredError(
      buildInitiationReleaseLoginHref(draft.id),
      'Your session expired before ForgeOps confirmed the release. Reauthenticate, then retry to reuse the exact release identity.',
    );
  }
  if ([408, 425, 429].includes(response.status) || response.status >= 500) {
    throw new BuildReleaseAmbiguousError(
      `ForgeOps returned ${String(response.status)} before confirming the release. Retry to reuse the exact release identity.`,
    );
  }
  if (!response.ok) {
    keyStore.clear(draft.id, requestFingerprint);
    throwConfirmedReleaseResponse(response, body);
  }

  const receipt = BrowserReleasedBuildReceiptSchema.safeParse(body);
  if (
    !receipt.success ||
    !releaseReceiptMatchesCommand(receipt.data, draft, report, dependencies.responseBinding)
  ) {
    throw new BuildReleaseAmbiguousError(
      'ForgeOps returned an invalid release receipt. Retry to reuse the exact release identity.',
    );
  }

  keyStore.clear(draft.id, requestFingerprint);
  return receipt.data;
}

export function BuildInitiationReleasePanel({
  draft,
  report,
  principalOrganizationId,
  principalPersonId,
  onReleased,
  onPendingChange,
  onRequestValidation,
  onReturnToScope,
}: {
  readonly draft: BuildInitiationDraft;
  readonly report: BrowserBuildCompletenessReport;
  readonly principalOrganizationId: string;
  readonly principalPersonId: string;
  readonly onReleased: (receipt: BrowserReleasedBuildReceipt) => void;
  readonly onPendingChange: (pending: boolean) => void;
  readonly onRequestValidation: () => void;
  readonly onReturnToScope: () => void;
}) {
  const [confirmed, setConfirmed] = useState(false);
  const [pending, setPending] = useState(false);
  const [receipt, setReceipt] = useState<BrowserReleasedBuildReceipt | null>(null);
  const [failure, setFailure] = useState<Error | null>(null);
  const keyStore = useRef<BuildReleaseIdempotencyKeyStore | null>(null);
  const failureHeading = useRef<HTMLHeadingElement | null>(null);
  const receiptHeading = useRef<HTMLHeadingElement | null>(null);
  keyStore.current ??= createBuildReleaseIdempotencyKeyStore();

  useEffect(() => {
    if (failure) failureHeading.current?.focus();
  }, [failure]);

  useEffect(() => {
    if (receipt) receiptHeading.current?.focus();
  }, [receipt]);

  async function release() {
    if (!confirmed || pending || receipt) return;
    setPending(true);
    onPendingChange(true);
    setFailure(null);
    try {
      const released = await releaseBuildInitiation(draft, report, {
        keyStore: keyStore.current!,
        responseBinding: {
          organizationId: principalOrganizationId,
          personId: principalPersonId,
        },
      });
      setReceipt(released);
      onReleased(released);
    } catch (caught) {
      setFailure(
        caught instanceof Error ? caught : new Error('The release could not be confirmed.'),
      );
    } finally {
      setPending(false);
      onPendingChange(false);
    }
  }

  if (receipt) {
    return <ImmutableReleaseReceipt headingRef={receiptHeading} receipt={receipt} />;
  }

  if (!report.readyForRelease || !report.releaseAuthorized) return null;

  return (
    <section
      aria-busy={pending}
      aria-labelledby="build-release-heading"
      className="grid gap-4 rounded-md border border-accent bg-surface p-5"
    >
      <div>
        <p className="m-0 font-mono text-[0.65rem] uppercase tracking-[0.14em] text-accent">
          Controlled mutation
        </p>
        <h2 className="mb-0 mt-2 text-xl font-semibold" id="build-release-heading">
          Release this saved build
        </h2>
      </div>
      <p className="m-0 max-w-3xl text-sm text-muted">
        Release atomically creates the project and build identity plus the five governed bindings.
        The released initiation becomes read-only; blank governed values remain explicit unknowns.
      </p>
      <dl className="m-0 grid gap-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="font-semibold">Validated version</dt>
          <dd className="m-0 font-mono">{report.validatedVersion}</dd>
        </div>
        <div>
          <dt className="font-semibold">Acknowledged unknowns</dt>
          <dd className="m-0 font-mono">
            {draft.sections.reviewRelease?.acknowledgedUnknownPaths.length ?? 0}
          </dd>
        </div>
        <div className="min-w-0 sm:col-span-2">
          <dt className="font-semibold">Draft digest</dt>
          <dd className="m-0 break-all font-mono text-xs">{report.draftDigestSha256}</dd>
        </div>
        <div className="min-w-0 sm:col-span-2">
          <dt className="font-semibold">Validation digest</dt>
          <dd className="m-0 break-all font-mono text-xs">{report.validationDigestSha256}</dd>
        </div>
      </dl>
      <label className="flex items-start gap-3 rounded-sm border border-line bg-background p-4 text-sm">
        <input
          checked={confirmed}
          className="mt-1"
          disabled={pending}
          onChange={(event) => setConfirmed(event.target.checked)}
          type="checkbox"
        />
        <span>
          I confirm this exact validated version, both digests, and all acknowledged unknowns for
          controlled release.
        </span>
      </label>
      <div>
        <button
          className={primaryButtonClass}
          disabled={!confirmed || pending}
          onClick={() => void release()}
          type="button"
        >
          {pending ? 'Releasing…' : 'Release build'}
        </button>
      </div>
      {failure ? (
        <ReleaseFailure
          draftId={draft.id}
          error={failure}
          headingRef={failureHeading}
          onRequestValidation={onRequestValidation}
          onReturnToScope={onReturnToScope}
        />
      ) : null}
    </section>
  );
}

function ReleaseFailure({
  draftId,
  error,
  headingRef,
  onRequestValidation,
  onReturnToScope,
}: {
  draftId: string;
  error: Error;
  headingRef: RefObject<HTMLHeadingElement | null>;
  onRequestValidation: () => void;
  onReturnToScope: () => void;
}) {
  const status =
    error instanceof BuildReleaseSessionExpiredError
      ? 401
      : error instanceof BuildReleaseApiError
        ? error.status
        : 503;
  const projectNameConflict =
    error instanceof BuildReleaseApiError && error.code === 'PROJECT_NAME_CONFLICT';
  const title =
    status === 401
      ? 'Reauthentication required'
      : status === 403
        ? 'Release authority changed'
        : status === 404
          ? 'Build initiation unavailable'
          : status === 409
            ? projectNameConflict
              ? 'Project name already exists'
              : 'A newer draft version exists'
            : status === 422
              ? 'Readiness report is no longer current'
              : 'Release outcome not confirmed';

  return (
    <div className="grid gap-3 rounded-sm border border-warning bg-background p-4" role="alert">
      <h3 className="m-0 text-base font-semibold" ref={headingRef} tabIndex={-1}>
        {title}
      </h3>
      <p className="m-0 text-sm text-muted">{error.message}</p>
      {error instanceof BuildReleaseSessionExpiredError ? (
        <div>
          <Link
            className={secondaryButtonClass}
            href={error.loginHref}
            rel="noreferrer"
            target="_blank"
          >
            Reauthenticate in a new tab
          </Link>
        </div>
      ) : null}
      {status === 403 || status === 422 ? (
        <div>
          <button className={secondaryButtonClass} onClick={onRequestValidation} type="button">
            Validate readiness again
          </button>
        </div>
      ) : null}
      {projectNameConflict ? (
        <div>
          <button className={secondaryButtonClass} onClick={onReturnToScope} type="button">
            Return to Scope and edit project name
          </button>
        </div>
      ) : null}
      {status === 404 ? (
        <div>
          <Link className={secondaryButtonClass} href="/projects/builds">
            Return to build initiations
          </Link>
        </div>
      ) : null}
      {status === 409 && !projectNameConflict ? (
        <div>
          <Link
            className={secondaryButtonClass}
            href={`/projects/builds/${encodeURIComponent(draftId)}`}
            rel="noreferrer"
            target="_blank"
          >
            Open latest draft in a new tab
          </Link>
        </div>
      ) : null}
    </div>
  );
}

export function ImmutableReleaseReceipt({
  receipt,
  headingRef,
}: {
  receipt: BrowserReleasedBuildReceipt;
  headingRef?: RefObject<HTMLHeadingElement | null>;
}) {
  const bindingRows = [
    ['Source set', receipt.bindings.sourceSetId],
    ['Tailoring effort', receipt.bindings.tailoringEffortId],
    ['Process-assurance case', receipt.bindings.processAssuranceCaseId],
    ['Work plan', receipt.bindings.workPlanId],
    ['Traveler draft revision', receipt.bindings.travelerDraftRevisionId],
  ] as const;

  return (
    <section
      aria-labelledby="build-release-receipt-heading"
      className="grid gap-4 rounded-md border border-accent bg-surface p-5"
    >
      <div>
        <p className="m-0 font-mono text-[0.65rem] uppercase tracking-[0.14em] text-accent">
          Immutable release receipt
        </p>
        <h2
          className="mb-0 mt-2 text-xl font-semibold"
          id="build-release-receipt-heading"
          ref={headingRef}
          tabIndex={-1}
        >
          Build released
        </h2>
      </div>
      <dl className="m-0 grid gap-3 text-sm sm:grid-cols-2">
        <ReceiptField label="Build" value={receipt.buildId} />
        <ReceiptField label="Project" value={receipt.projectId} />
        <ReceiptField label="Program" value={receipt.programId} />
        <ReceiptField label="Build initiation" value={receipt.buildInitiationId} />
        <ReceiptField
          label="Released initiation version"
          value={String(receipt.releasedInitiationVersion)}
        />
        <ReceiptField label="Released at" value={receipt.releasedAt} />
        <ReceiptField label="Released by" value={receipt.releasedByPersonId} />
        <ReceiptField label="Organization" value={receipt.organizationId} />
        <ReceiptField label="Draft digest" value={receipt.draftDigestSha256} wide />
        <ReceiptField label="Validation digest" value={receipt.validationDigestSha256} wide />
      </dl>
      <div>
        <h3 className="m-0 text-base font-semibold">Governed bindings</h3>
        <ul className="mb-0 mt-3 grid gap-2 pl-5 text-sm">
          {bindingRows.map(([label, value]) => (
            <li className="break-all" key={label}>
              <span className="font-semibold">{label}:</span>{' '}
              <span className="font-mono">{value}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function ReceiptField({
  label,
  value,
  wide = false,
}: {
  label: string;
  value: string;
  wide?: boolean;
}) {
  return (
    <div className={`min-w-0 ${wide ? 'sm:col-span-2' : ''}`}>
      <dt className="font-semibold">{label}</dt>
      <dd className="m-0 break-all font-mono text-xs">{value}</dd>
    </div>
  );
}

function releaseReceiptMatchesCommand(
  receipt: BrowserReleasedBuildReceipt,
  draft: BuildInitiationDraft,
  report: BrowserBuildCompletenessReport,
  responseBinding: ReleaseBuildDependencies['responseBinding'],
): boolean {
  return (
    receipt.organizationId === draft.organizationId &&
    receipt.organizationId === responseBinding.organizationId &&
    receipt.programId === draft.programId &&
    receipt.buildInitiationId === draft.id &&
    receipt.releasedInitiationVersion === draft.version + 1 &&
    receipt.draftDigestSha256 === report.draftDigestSha256 &&
    receipt.validationDigestSha256 === report.validationDigestSha256 &&
    receipt.releasedByPersonId === responseBinding.personId
  );
}

function throwConfirmedReleaseResponse(response: Response, body: unknown): never {
  const parsed = ApiErrorSchema.safeParse(body);
  const rejectionCode =
    parsed.success &&
    parsed.data.details !== null &&
    typeof parsed.data.details === 'object' &&
    'rejectionCode' in parsed.data.details &&
    typeof parsed.data.details.rejectionCode === 'string'
      ? parsed.data.details.rejectionCode
      : null;
  const code = rejectionCode ?? (parsed.success ? parsed.data.code : null);
  const upstreamMessage =
    parsed.success && response.status < 500
      ? parsed.data.message
      : `ForgeOps could not complete the release (${String(response.status)}).`;
  const message =
    response.status === 403
      ? 'Your release authority changed. Validate readiness again before retrying.'
      : response.status === 404
        ? 'This build initiation is no longer available to the authenticated organization.'
        : response.status === 409
          ? code === 'PROJECT_NAME_CONFLICT'
            ? 'A project with this name already exists in the selected program. Return to Scope and choose a unique project name.'
            : 'This draft changed after validation. Open the latest saved version and reconcile it.'
          : response.status === 422
            ? 'The saved draft, digests, or acknowledged unknowns no longer match this readiness report.'
            : upstreamMessage;
  throw new BuildReleaseApiError(response.status, code, message);
}

async function canonicalReleaseRequestDigest(value: unknown): Promise<string> {
  const cryptoProvider = globalThis.crypto;
  if (!cryptoProvider?.subtle) {
    throw new Error('WebCrypto is required to protect BUILD-02 release identity.');
  }
  const bytes = new TextEncoder().encode(canonicalJson(value));
  const digest = await cryptoProvider.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((entry) => canonicalJson(entry)).join(',')}]`;
  return `{${Object.entries(value as Record<string, unknown>)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`)
    .join(',')}}`;
}

function readRememberedIdentity(
  storage: StorageLike | null,
  identity: string,
): RememberedReleaseIdentity | null {
  const raw = safeStorageRead(storage, identity);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<RememberedReleaseIdentity>;
    if (
      parsed.contractVersion === 1 &&
      typeof parsed.fingerprint === 'string' &&
      /^[a-f0-9]{64}$/u.test(parsed.fingerprint) &&
      BuildMutationIdempotencyKeySchema.safeParse(parsed.idempotencyKey).success
    ) {
      return {
        contractVersion: 1,
        fingerprint: parsed.fingerprint,
        idempotencyKey: parsed.idempotencyKey as string,
      };
    }
  } catch {
    // Corrupt browser state is replaced by a new command-bound identity.
  }
  safeStorageRemove(storage, identity);
  return null;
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
    // The mounted wizard still retains the exact identity in memory.
  }
}

function safeStorageRemove(storage: StorageLike | null, key: string): void {
  if (!storage) return;
  try {
    storage.removeItem(key);
  } catch {
    // A failed removal cannot affect the current in-memory identity.
  }
}
