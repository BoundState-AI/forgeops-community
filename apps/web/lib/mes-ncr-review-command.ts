// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
export type NcrReviewScope = {
  organizationId: string;
  personId: string;
  sessionId: string;
  ncrId: string;
  command: 'proposal' | 'vote';
  target: string;
};
type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export type NcrReviewKeyStore = {
  keyFor(fingerprint: string): string;
  acknowledge(fingerprint: string, submittedKey: string): void;
};
const PREFIX = 'forgeops:mes4b:human-review:v1:';
const KEY = /^mes4b-review-[0-9a-f-]{36}$/u;

/** Same opaque fingerprint-map pattern as the BUILD-02 retry-safe create flow. */
export function createNcrReviewKeyStore(
  options: { storage?: StorageLike | null; idFactory?: () => string } = {},
): NcrReviewKeyStore {
  const memory = new Map<string, string>();
  const storage = () => {
    if (options.storage !== undefined) return options.storage;
    try {
      return typeof window === 'undefined' ? null : window.sessionStorage;
    } catch {
      return null;
    }
  };
  return {
    keyFor(fingerprint) {
      if (!/^[a-f0-9]{64}$/u.test(fingerprint))
        throw new Error('The exact NCR review fingerprint is required.');
      const existing = memory.get(fingerprint);
      if (existing) return existing;
      let persisted: string | null = null;
      try {
        persisted = storage()?.getItem(`${PREFIX}${fingerprint}`) ?? null;
      } catch {
        /* Keep exact retries in memory when storage is unavailable. */
      }
      const key =
        persisted && KEY.test(persisted)
          ? persisted
          : `mes4b-review-${(options.idFactory ?? (() => crypto.randomUUID()))()}`;
      memory.set(fingerprint, key);
      try {
        storage()?.setItem(`${PREFIX}${fingerprint}`, key);
      } catch {
        /* Same mounted form still retains the key. */
      }
      return key;
    },
    acknowledge(fingerprint, submittedKey) {
      if (memory.get(fingerprint) !== submittedKey) return;
      memory.delete(fingerprint);
      try {
        if (storage()?.getItem(`${PREFIX}${fingerprint}`) === submittedKey)
          storage()?.removeItem(`${PREFIX}${fingerprint}`);
      } catch {
        /* Retaining a confirmed key is safe; it replays rather than duplicates. */
      }
    },
  };
}

export async function ncrReviewCommandFingerprint(
  scope: NcrReviewScope,
  fields: readonly string[],
  formData: FormData,
): Promise<string> {
  if (Object.values(scope).some((value) => !value))
    throw new Error('The authenticated NCR review scope is unavailable.');
  const material = fields.toSorted().map((name) => [name, String(formData.get(name) ?? '').trim()]);
  // FormData supplied by React's form action includes the clicked submitter's
  // name/value: APPROVE and REJECT must never share a command fingerprint.
  const canonicalScope = Object.entries(scope).sort(([left], [right]) =>
    left < right ? -1 : left > right ? 1 : 0,
  );
  const bytes = new TextEncoder().encode(
    JSON.stringify({ version: 1, scope: canonicalScope, material }),
  );
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function executeNcrReviewCommand<State extends { status: string }>(
  scope: NcrReviewScope,
  fields: readonly string[],
  formData: FormData,
  execute: (formData: FormData) => Promise<State>,
  keys: NcrReviewKeyStore,
): Promise<State> {
  const fingerprint = await ncrReviewCommandFingerprint(scope, fields, formData);
  const submittedKey = keys.keyFor(fingerprint);
  formData.set('idempotencyKey', submittedKey);
  const result = await execute(formData);
  // Only a confirmed success clears this submitted entry. Throws, malformed
  // responses, and server refusals retain it, never the currently edited draft.
  if (result.status === 'success') keys.acknowledge(fingerprint, submittedKey);
  return result;
}
