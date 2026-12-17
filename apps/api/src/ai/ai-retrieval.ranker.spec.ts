// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import { DeterministicAiRetrievalRanker } from './ai-retrieval.ranker';
import type { RetrievalAuthorizedCandidate } from './ai-retrieval.store';

const candidates: RetrievalAuthorizedCandidate[] = [
  {
    recordKind: 'WORK_ITEM',
    recordId: '0190f000-0000-7000-8000-000000000001',
    revisionId: '0190f000-0000-7000-8000-000000000002',
    organizationId: '0190f000-0000-7000-8000-000000000003',
    displayId: 'WORK-000001',
    title: 'Synthetic qualification evidence',
    text: 'The fictional assembly retains synthetic qualification evidence.',
  },
  {
    recordKind: 'SOURCE_REQUIREMENT',
    recordId: '0190f000-0000-7000-8000-000000000004',
    revisionId: '0190f000-0000-7000-8000-000000000005',
    organizationId: '0190f000-0000-7000-8000-000000000003',
    displayId: 'SYN-002',
    title: 'SYN-002',
    text: 'A different synthetic requirement.',
  },
];

describe('DeterministicAiRetrievalRanker', () => {
  it('returns only matching records from the exact authorized input set', async () => {
    const ranked = await new DeterministicAiRetrievalRanker().rank({
      query: 'qualification evidence',
      candidates,
      limit: 10,
    });

    expect(ranked).toHaveLength(1);
    expect(ranked[0]).toMatchObject({
      recordId: candidates[0]?.recordId,
      revisionId: candidates[0]?.revisionId,
      displayId: 'WORK-000001',
    });
    expect(candidates[0]?.text).toContain(ranked[0]?.snippet);
  });

  it('returns no fallback records when the authorized set has no match', async () => {
    await expect(
      new DeterministicAiRetrievalRanker().rank({
        query: 'compartmented phrase',
        candidates,
        limit: 10,
      }),
    ).resolves.toEqual([]);
  });
});
