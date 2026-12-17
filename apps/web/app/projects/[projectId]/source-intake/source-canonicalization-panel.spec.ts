// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { CanonicalSourceWorkflow } from './canonical-source-workflow';

import {
  CanonicalizationApiError,
  CanonicalizationStatus,
  CanonicalizationTransportError,
  SourceCanonicalizationPanel,
  canonicalizationRequestIdentity,
  canonicalizationWriteFromForm,
  canonicalizationStateMessage,
  preservesCanonicalizationKey,
  loadSourceCanonicalizationSummaries,
  reconcilesAmbiguousCanonicalization,
  canonicalizationMessage,
} from './source-canonicalization-panel';
import {
  parseSourceCanonicalizationResult,
  parseSourceCanonicalizationSummaries,
  type SourceCanonicalizationSummary,
  type SourceIntakeView,
} from './source-intake-types';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

describe('canonicalization failure navigation', () => {
  it('returns an expired session to login with its encoded local intake destination', () => {
    const navigate = vi.fn();
    const project = 'project/with?reserved#characters';
    const message = canonicalizationMessage(
      new CanonicalizationApiError(401, 'UNAUTHORIZED', 'Unauthorized'),
      project,
      navigate,
    );
    expect(message).toBe('Your session expired. Sign in again.');
    expect(navigate).toHaveBeenCalledExactlyOnceWith(
      `/login?next=${encodeURIComponent(`/projects/${encodeURIComponent(project)}/source-intake`)}`,
    );
  });

  it.each([
    [
      new CanonicalizationApiError(403, 'FORBIDDEN', 'Forbidden'),
      'Your current role cannot change controlled document revisions.',
    ],
    [new CanonicalizationTransportError('Result unknown.'), 'Result unknown.'],
  ])('does not navigate on a role denial or transport failure', (error, expected) => {
    const navigate = vi.fn();
    expect(canonicalizationMessage(error, 'project', navigate)).toBe(expected);
    expect(navigate).not.toHaveBeenCalled();
  });
});

const projectId = '018f4d9a-7b2c-7e31-8f43-100000000002';
const sourceIntakeId = '018f4d9a-7b2c-7e31-8f43-100000000005';
const documentRevisionId = '018f4d9a-7b2c-7e31-8f43-100000000006';
const documentId = '018f4d9a-7b2c-7e31-8f43-100000000007';
const attemptId = '018f4d9a-7b2c-7e31-8f43-100000000008';
const artifactId = '018f4d9a-7b2c-7e31-8f43-100000000009';
const createdByPersonId = '018f4d9a-7b2c-7e31-8f43-100000000003';

describe('canonicalization status batches', () => {
  const ids = Array.from(
    { length: 101 },
    (_, index) => `0190f000-0000-7000-8000-${String(index + 1).padStart(12, '0')}`,
  );
  function pending(id: string) {
    return {
      id,
      projectId,
      sourceIntakeId: id,
      state: 'PENDING',
      artifact: null,
      parserId: null,
      parserVersion: null,
      failureCode: null,
      originalSourceFileSha256: 'a'.repeat(64),
      createdByPersonId,
      createdAt: '2026-09-06T12:00:00.000Z',
    };
  }

  it('loads every requested source beyond the first 100 without an unbounded response', async () => {
    const requested: string[][] = [];
    const fetcher = vi.fn(async (input: string) => {
      const batch = new URL(input, 'https://forgeops.invalid').searchParams
        .get('sourceIntakeIds')!
        .split(',');
      requested.push(batch);
      return Response.json({ items: batch.map(pending), complete: true });
    });
    vi.stubGlobal('fetch', fetcher);
    try {
      const result = await loadSourceCanonicalizationSummaries(projectId, ids);
      expect(result.items.map((item) => item.sourceIntakeId)).toEqual(ids);
      expect(result.complete).toBe(true);
      expect(requested.map((batch) => batch.length)).toEqual([100, 1]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each([
    { items: [pending(ids[0]!)], complete: false },
    { items: [pending(ids[1]!)], complete: true },
  ])('rejects incomplete or unrelated status batches', async (value) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(value)));
    try {
      await expect(
        loadSourceCanonicalizationSummaries(projectId, [ids[0]!]),
      ).rejects.toBeInstanceOf(CanonicalizationTransportError);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('does not return partial status after a later batch fails', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ items: ids.slice(0, 100).map(pending), complete: true }),
      )
      .mockResolvedValueOnce(
        Response.json({ code: 'UNAVAILABLE', message: 'Synthetic failure' }, { status: 503 }),
      );
    vi.stubGlobal('fetch', fetcher);
    try {
      await expect(loadSourceCanonicalizationSummaries(projectId, ids)).rejects.toBeInstanceOf(
        CanonicalizationApiError,
      );
      expect(fetcher).toHaveBeenCalledTimes(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

const source: SourceIntakeView = {
  id: sourceIntakeId,
  projectId,
  fileName: 'synthetic-source.txt',
  extension: 'txt',
  declaredMediaType: 'text/plain',
  mediaType: 'text/plain',
  declaredByteLength: 32,
  byteLength: 32,
  pageCount: null,
  sha256: 'a'.repeat(64),
  status: 'ACCEPTED',
  uploadState: 'COMPLETED',
  scanState: 'CLEAN',
  quarantineReason: null,
  duplicateOfId: null,
  retention: { policy: 'PROJECT_LIFETIME' },
  retainedUntil: null,
  failure: null,
  receivedAt: '2026-08-31T12:00:00.000Z',
  createdAt: '2026-08-31T11:59:00.000Z',
  createdByPersonId,
};

const summary: SourceCanonicalizationSummary = {
  id: attemptId,
  projectId,
  sourceIntakeId,
  state: 'SUCCEEDED',
  originalSourceFileSha256: 'a'.repeat(64),
  parserId: 'forgeops.tail02.text',
  parserVersion: '1.0.0',
  failureCode: null,
  artifact: {
    id: artifactId,
    projectId,
    sourceIntakeId,
    documentRevision: {
      id: documentRevisionId,
      documentId,
      documentNumber: 'SYN-T02-001',
      title: 'Synthetic canonical source',
      revisionLabel: 'A',
      state: 'DRAFT',
      version: 1,
    },
    originalSourceFileSha256: 'a'.repeat(64),
    canonicalContentSha256: 'b'.repeat(64),
    parserId: 'forgeops.tail02.text',
    parserVersion: '1.0.0',
    formatVersion: 'forge-canonical-text/v1',
    encoding: 'UTF-8',
    unicodeNormalization: 'NFC',
    lineEndingRule: 'LF',
    ocrDisposition: 'NOT_APPLICABLE',
    ocrProvenance: null,
    accountingKind: 'LINE',
    accountingUnitCount: 1,
    sourceMapSpanCount: 1,
    createdByPersonId,
    createdAt: '2026-08-31T12:05:00.000Z',
  },
  createdByPersonId,
  createdAt: '2026-08-31T12:05:00.000Z',
};

describe('SourceCanonicalizationPanel', () => {
  it('shows extraction only to an eligible role and never treats release authority as extraction authority', () => {
    if (!summary.artifact) throw new Error('Expected the synthetic artifact fixture.');
    const artifact = {
      ...summary.artifact,
      documentRevision: { ...summary.artifact.documentRevision, state: 'RELEASED' as const },
    };
    for (const canMutate of [false, true]) {
      const html = renderToStaticMarkup(
        createElement(CanonicalSourceWorkflow, { artifact, canMutate, onChanged: async () => {} }),
      );
      expect(html).not.toContain('Request extraction');
      expect(html).not.toContain('name="rulePackDigest"');
    }
    const html = renderToStaticMarkup(
      createElement(CanonicalSourceWorkflow, {
        artifact,
        canMutate: false,
        canExtract: true,
        onChanged: async () => {},
      }),
    );
    expect(html).toContain('Request extraction');
    expect(html).toContain('name="rulePackDigest"');
    expect(html).not.toContain('Release approved revision');
  });

  it('does not expose draft review or approved release commands from extraction authority alone', () => {
    if (!summary.artifact) throw new Error('Expected the synthetic artifact fixture.');
    for (const state of ['DRAFT', 'APPROVED'] as const) {
      const html = renderToStaticMarkup(
        createElement(CanonicalSourceWorkflow, {
          artifact: {
            ...summary.artifact,
            documentRevision: { ...summary.artifact.documentRevision, state },
          },
          canMutate: false,
          canExtract: true,
          onChanged: async () => {},
        }),
      );
      expect(html).not.toContain('Request quality review');
      expect(html).not.toContain('Release approved revision');
      expect(html).not.toContain('Request extraction');
    }
  });

  it.each(['PENDING', 'RETRYABLE', 'FAILED'] as const)('never renders %s as success', (state) => {
    const pending = {
      ...summary,
      state,
      artifact: null,
      failureCode: state === 'PENDING' ? null : 'ENGINE_FAILURE',
    } as SourceCanonicalizationSummary;
    expect(canonicalizationStateMessage(pending)).not.toContain('succeeded');
    expect(
      renderToStaticMarkup(
        createElement(CanonicalizationStatus, { known: true, summary: pending }),
      ),
    ).not.toContain('Canonicalization succeeded');
  });

  it('shows loading, reload, and strict create-or-bind controls to document control', () => {
    const html = renderToStaticMarkup(
      createElement(SourceCanonicalizationPanel, {
        projectId,
        canMutate: true,
        sources: [source],
      }),
    );

    expect(html).toContain('Loading canonicalization status');
    expect(html).toContain('Reload status');
    expect(html).toContain('Create controlled revision');
    expect(html).toContain('Bind existing revision');
    expect(html).toContain('Create revision and canonicalize');
    expect(html).not.toContain('sourceText');
    expect(html).not.toContain('storageObjectKey');
    expect(html).not.toContain('parserVersion');
  });

  it('keeps accepted-source status visible but hides every mutation control from readers', () => {
    const html = renderToStaticMarkup(
      createElement(SourceCanonicalizationPanel, {
        projectId,
        canMutate: false,
        sources: [source],
      }),
    );

    expect(html).toContain('synthetic-source.txt');
    expect(html).toContain('Canonicalization status pending');
    expect(html).toContain('Reload status');
    expect(html).not.toContain('Document revision action');
    expect(html).not.toContain('canonicalize</button>');
  });

  it('renders durable document identity and a typed quarantine state without canonical content', () => {
    const quarantined: SourceCanonicalizationSummary = {
      ...summary,
      state: 'QUARANTINED',
      failureCode: 'ENCRYPTED_SOURCE',
      artifact: null,
    };
    const html = renderToStaticMarkup(
      createElement(CanonicalizationStatus, { known: true, summary: quarantined }),
    );

    expect(html).toContain('Quarantined');
    expect(html).toContain('ENCRYPTED_SOURCE');
    expect(html).not.toContain('SYN-T02-001');
    expect(html).not.toContain('Synthetic canonical source');
    expect(html).not.toContain(`Revision A`);
    expect(html).not.toContain(documentRevisionId);
    expect(html).not.toContain('canonicalBytes');
    expect(html).not.toContain('sourceMap');
  });

  it('builds exactly one create or bind command and normalizes user-entered metadata', () => {
    const create = new FormData();
    create.set('documentMode', 'CREATE');
    create.set('documentNumber', '  SYN-T02-001  ');
    create.set('title', '  Synthetic canonical source  ');
    create.set('revisionLabel', '  A  ');
    expect(canonicalizationWriteFromForm(sourceIntakeId, create)).toEqual({
      sourceIntakeId,
      document: {
        documentNumber: 'SYN-T02-001',
        title: 'Synthetic canonical source',
        revisionLabel: 'A',
      },
    });

    const bind = new FormData();
    bind.set('documentMode', 'BIND');
    bind.set('documentRevisionId', documentRevisionId.toUpperCase());
    expect(canonicalizationWriteFromForm(sourceIntakeId, bind)).toEqual({
      sourceIntakeId,
      documentRevisionId,
    });
    expect(JSON.stringify(canonicalizationWriteFromForm(sourceIntakeId, bind))).not.toMatch(
      /sourceText|sha256|parser|storage|ocr/iu,
    );
  });

  it('reuses one key only for the exact request and rotates when document metadata changes', () => {
    const createKey = vi
      .fn<() => string>()
      .mockReturnValueOnce('source-canonicalize-one')
      .mockReturnValueOnce('source-canonicalize-two');
    const first = canonicalizationRequestIdentity(
      undefined,
      { sourceIntakeId, documentRevisionId },
      createKey,
    );
    const replay = canonicalizationRequestIdentity(
      first,
      { sourceIntakeId, documentRevisionId },
      createKey,
    );
    const changed = canonicalizationRequestIdentity(
      replay,
      {
        sourceIntakeId,
        document: { documentNumber: 'SYN-2', title: 'Changed request', revisionLabel: 'B' },
      },
      createKey,
    );

    expect(replay).toBe(first);
    expect(changed.idempotencyKey).toBe('source-canonicalize-two');
    expect(createKey).toHaveBeenCalledTimes(2);
  });

  it('preserves retry identity for ambiguous outcomes and rotates only after confirmed rejection', () => {
    expect(preservesCanonicalizationKey(new CanonicalizationTransportError('lost'))).toBe(true);
    expect(preservesCanonicalizationKey(new CanonicalizationApiError(408, null, 'timeout'))).toBe(
      true,
    );
    expect(preservesCanonicalizationKey(new CanonicalizationApiError(503, null, 'unknown'))).toBe(
      true,
    );
    expect(
      preservesCanonicalizationKey(new CanonicalizationApiError(403, 'FORBIDDEN', 'denied')),
    ).toBe(false);
    expect(
      preservesCanonicalizationKey(
        new CanonicalizationApiError(409, 'IDEMPOTENCY_KEY_REUSED', 'mismatch'),
      ),
    ).toBe(false);
  });

  it('accepts only a bounded summary projection and rejects full artifact details', () => {
    expect(parseSourceCanonicalizationSummaries({ items: [summary], complete: true })).toEqual({
      items: [summary],
      complete: true,
    });
    expect(parseSourceCanonicalizationResult({ outcome: 'REPLAYED', attempt: summary })).toEqual({
      outcome: 'REPLAYED',
      attempt: summary,
    });
    expect(() => parseSourceCanonicalizationResult({ outcome: 'REPLAYED', summary })).toThrow();
    for (const authority of [
      { accounting: [] },
      { sourceMap: [] },
      { canonicalBytes: 'untrusted' },
      { parserVersion: 'attacker' },
      { storageObjectKey: 'private' },
    ]) {
      expect(() =>
        parseSourceCanonicalizationSummaries({
          items: [{ ...summary, ...authority }],
          complete: true,
        }),
      ).toThrow();
    }
  });

  it('reconciles ambiguity only from a previously proven exact terminal replay', () => {
    expect(
      reconcilesAmbiguousCanonicalization(
        {
          fingerprint: 'new-request',
          expectedTerminalAttemptId: null,
        },
        attemptId,
      ),
    ).toBe(false);
    expect(
      reconcilesAmbiguousCanonicalization(
        {
          fingerprint: 'unknown-baseline',
          expectedTerminalAttemptId: null,
        },
        artifactId,
      ),
    ).toBe(false);
    expect(
      reconcilesAmbiguousCanonicalization(
        {
          fingerprint: 'new-request',
          expectedTerminalAttemptId: null,
        },
        artifactId,
      ),
    ).toBe(false);
    expect(
      reconcilesAmbiguousCanonicalization(
        {
          fingerprint: 'known-replay',
          expectedTerminalAttemptId: attemptId,
        },
        attemptId,
      ),
    ).toBe(true);
    expect(
      reconcilesAmbiguousCanonicalization(
        {
          fingerprint: 'known-replay',
          expectedTerminalAttemptId: attemptId,
        },
        artifactId,
      ),
    ).toBe(false);
  });

  it('rejects an unbounded collection before any row can be rendered', () => {
    expect(() =>
      parseSourceCanonicalizationSummaries({
        items: Array.from({ length: 101 }, () => summary),
        complete: false,
      }),
    ).toThrow();
  });
});
