// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import {
  createNcrReviewKeyStore,
  executeNcrReviewCommand,
  ncrReviewCommandFingerprint,
  type NcrReviewScope,
} from './mes-ncr-review-command';

const scope: NcrReviewScope = {
  organizationId: 'synthetic-org',
  personId: 'quality',
  sessionId: 'quality-session',
  ncrId: 'synthetic-ncr',
  command: 'vote',
  target: 'proposal-id:exact-digest',
};
const fields = ['rationale', 'vote'];
function form(vote = 'APPROVE', rationale = 'Synthetic independent review') {
  const value = new FormData();
  value.set('vote', vote);
  value.set('rationale', rationale);
  return value;
}
function storage() {
  const rows = new Map<string, string>();
  return {
    rows,
    getItem: (key: string) => rows.get(key) ?? null,
    setItem: (key: string, value: string) => {
      rows.set(key, value);
    },
    removeItem: (key: string) => {
      rows.delete(key);
    },
  };
}

describe('NCR exact review command retries', () => {
  it('retains an ambiguous key across exact retries and a new page store without storing review text', async () => {
    const persisted = storage();
    const seen: string[] = [];
    const interrupted = async (request: FormData) => {
      seen.push(String(request.get('idempotencyKey')));
      throw new Error('synthetic interrupted response');
    };
    const first = createNcrReviewKeyStore({ storage: persisted });
    await expect(
      executeNcrReviewCommand(scope, fields, form(), interrupted, first),
    ).rejects.toThrow('interrupted');
    await expect(
      executeNcrReviewCommand(scope, fields, form(), interrupted, first),
    ).rejects.toThrow('interrupted');
    const reloaded = createNcrReviewKeyStore({ storage: persisted });
    await expect(
      executeNcrReviewCommand(scope, fields, form(), interrupted, reloaded),
    ).rejects.toThrow('interrupted');
    expect(new Set(seen).size).toBe(1);
    expect(JSON.stringify([...persisted.rows])).not.toContain('Synthetic independent review');
  });

  it('distinguishes rejection, changed rationale, actor/session, and exact target while retaining prior ambiguous entries', async () => {
    const keys = createNcrReviewKeyStore({ storage: storage() });
    const first = await ncrReviewCommandFingerprint(scope, fields, form());
    const initial = keys.keyFor(first);
    for (const [candidateScope, request] of [
      [scope, form('REJECT')],
      [scope, form('APPROVE', 'Changed rationale')],
      [{ ...scope, sessionId: 'new-session' }, form()],
      [{ ...scope, personId: 'manufacturing' }, form()],
      [{ ...scope, target: 'new-proposal-digest' }, form()],
    ] as const)
      expect(
        keys.keyFor(await ncrReviewCommandFingerprint(candidateScope, fields, request)),
      ).not.toBe(initial);
    expect(keys.keyFor(first)).toBe(initial);
  });

  it('clears only the successfully confirmed submitted entry and preserves errors', async () => {
    const persisted = storage();
    const keys = createNcrReviewKeyStore({ storage: persisted });
    const original = await ncrReviewCommandFingerprint(scope, fields, form());
    const oldKey = keys.keyFor(original);
    await executeNcrReviewCommand(scope, fields, form(), async () => ({ status: 'error' }), keys);
    expect(keys.keyFor(original)).toBe(oldKey);
    const changed = await ncrReviewCommandFingerprint(scope, fields, form('REJECT'));
    const changedKey = keys.keyFor(changed);
    await executeNcrReviewCommand(scope, fields, form(), async () => ({ status: 'success' }), keys);
    expect(keys.keyFor(original)).not.toBe(oldKey);
    expect(keys.keyFor(changed)).toBe(changedKey);
  });

  it('ignores non-command fields and retains exact mounted retries if browser storage is denied', async () => {
    const denied = {
      getItem() {
        throw new Error('denied');
      },
      setItem() {
        throw new Error('denied');
      },
      removeItem() {
        throw new Error('denied');
      },
    };
    const keys = createNcrReviewKeyStore({ storage: denied });
    const first = await ncrReviewCommandFingerprint(scope, fields, form());
    const extra = form();
    extra.set('idempotencyKey', 'old-key');
    extra.set('unrelated-ui-state', 'expanded');
    expect(await ncrReviewCommandFingerprint(scope, fields, extra)).toBe(first);
    expect(keys.keyFor(first)).toBe(keys.keyFor(first));
  });
});
