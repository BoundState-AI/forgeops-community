// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import {
  RETRIEVAL_AUTHORIZED_DATA_DISCLAIMER,
  RetrievalCitationSchema,
  RetrievalRequestSchema,
  RetrievalResultSchema,
  RetrievalScopeSchema,
} from './retrieval';

const ORGANIZATION_ID = '0190f000-0000-7000-8000-000000000001';
const RECORD_ID = '0190f000-0000-7000-8000-000000000002';
const REVISION_ID = '0190f000-0000-7000-8000-000000000003';

describe('M3.2 retrieval contracts', () => {
  it('accepts only the identifier declared by the scope discriminator', () => {
    expect(RetrievalScopeSchema.parse({ kind: 'PROJECT', projectId: RECORD_ID })).toEqual({
      kind: 'PROJECT',
      projectId: RECORD_ID,
    });
    expect(
      RetrievalScopeSchema.safeParse({
        kind: 'PROJECT',
        projectId: RECORD_ID,
        requirementSetId: REVISION_ID,
      }).success,
    ).toBe(false);
    expect(RetrievalScopeSchema.safeParse({ kind: 'DOCUMENT_REVISION' }).success).toBe(false);
  });

  it('normalizes an omitted request window without accepting unknown fields', () => {
    expect(RetrievalRequestSchema.parse({ q: '  synthetic evidence  ' })).toEqual({
      q: 'synthetic evidence',
      scope: { kind: 'ORGANIZATION' },
      limit: 25,
      offset: 0,
    });
    expect(RetrievalRequestSchema.safeParse({ q: 'evidence', deniedCount: 1 }).success).toBe(false);
  });

  it('requires immutable record and revision identifiers without denial metadata', () => {
    const citation = RetrievalCitationSchema.parse({
      recordKind: 'WORK_ITEM',
      recordId: RECORD_ID,
      revisionId: REVISION_ID,
    });
    const result = RetrievalResultSchema.parse({
      organizationId: ORGANIZATION_ID,
      items: [],
      citations: [],
      total: 0,
      limit: 25,
      offset: 0,
      hasMore: false,
      availability: 'READY',
      disclaimer: RETRIEVAL_AUTHORIZED_DATA_DISCLAIMER,
    });

    expect(citation.revisionId).toBe(REVISION_ID);
    expect(result).not.toHaveProperty('deniedCount');
    expect(result).not.toHaveProperty('reason');
  });

  it('rejects results whose citations do not match their items', () => {
    const base = {
      organizationId: ORGANIZATION_ID,
      items: [
        {
          recordKind: 'WORK_ITEM',
          recordId: RECORD_ID,
          revisionId: REVISION_ID,
          displayId: 'WORK-000001',
          title: 'Synthetic work',
          snippet: 'Synthetic work content',
          rank: 1,
        },
      ],
      total: 1,
      limit: 25,
      offset: 0,
      hasMore: false,
      availability: 'READY',
      disclaimer: RETRIEVAL_AUTHORIZED_DATA_DISCLAIMER,
    } as const;

    expect(RetrievalResultSchema.safeParse({ ...base, citations: [] }).success).toBe(false);
    expect(
      RetrievalResultSchema.safeParse({
        ...base,
        citations: [{ recordKind: 'WORK_ITEM', recordId: RECORD_ID, revisionId: ORGANIZATION_ID }],
      }).success,
    ).toBe(false);
  });
});
