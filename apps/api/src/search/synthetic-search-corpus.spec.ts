// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import {
  buildSyntheticSearchCorpus,
  M42_LEAK_QUERY,
  M42_RESTRICTED_ID,
} from './synthetic-search-corpus';

describe('M4.2: synthetic search corpus', () => {
  it('builds the same visible documents for the same count', () => {
    const first = buildSyntheticSearchCorpus({ workItemCount: 25 });
    const second = buildSyntheticSearchCorpus({ workItemCount: 25 });

    expect(first).toEqual(second);
    expect(first.documents).toHaveLength(25);
    expect(first.documents.every((document) => document.visible)).toBe(true);
    expect(JSON.stringify(first)).not.toMatch(/nasa|examplecorp|password|secret-token/i);
  });

  it('offsets identifiers so a partial resume cannot collide with earlier rows', () => {
    const first = buildSyntheticSearchCorpus({ workItemCount: 3 });
    const resumed = buildSyntheticSearchCorpus({ workItemCount: 2, startIndex: 3 });
    const ids = new Set([
      ...first.documents.map((document) => document.recordId),
      ...resumed.documents.map((document) => document.recordId),
    ]);
    const displayIds = new Set([
      ...first.documents.map((document) => document.displayId),
      ...resumed.documents.map((document) => document.displayId),
    ]);

    expect(ids.size).toBe(5);
    expect(displayIds.size).toBe(5);
    expect(resumed.documents[0]?.displayId).toBe('WORK-900004');
  });

  it('adds a hidden restricted match without changing visible document identities', () => {
    const visible = buildSyntheticSearchCorpus({ workItemCount: 4 });
    const mixed = buildSyntheticSearchCorpus({ workItemCount: 4, includeRestrictedMatch: true });

    expect(mixed.documents).toHaveLength(5);
    expect(mixed.documents.slice(0, 4)).toEqual(visible.documents);
    expect(mixed.documents[4]).toMatchObject({
      recordId: M42_RESTRICTED_ID,
      visible: false,
    });
    expect(mixed.documents[4]?.searchText).toContain(M42_LEAK_QUERY);
  });
});
