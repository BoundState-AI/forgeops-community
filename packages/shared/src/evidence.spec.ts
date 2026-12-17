// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { buildEvidenceBundleManifestCanonicalString } from './evidence';

describe('M2.4 evidence bundle manifests', () => {
  it('are invariant to input member order', () => {
    fc.assert(
      fc.property(fc.uniqueArray(fc.uuid(), { minLength: 1, maxLength: 20 }), (ids) => {
        const members = ids.map((memberObjectId, index) => ({
          memberObjectType: 'WorkItem',
          memberObjectId,
          pinnedRevision: { kind: 'WORK_ITEM_VERSION' as const, version: index + 1 },
          memberContentHash: null,
        }));
        const input = {
          completeness: 'COMPLETE' as const,
          validityConditions: null,
          originatingSystem: 'property-test',
          members,
        };

        expect(buildEvidenceBundleManifestCanonicalString(input)).toBe(
          buildEvidenceBundleManifestCanonicalString({ ...input, members: [...members].reverse() }),
        );
      }),
    );
  });

  it('changes when authoritative member content changes', () => {
    const base = {
      completeness: 'COMPLETE' as const,
      validityConditions: null,
      originatingSystem: 'test',
      members: [
        {
          memberObjectType: 'EvidenceRecord',
          memberObjectId: '0190f000-0000-7000-8000-000000000001',
          pinnedRevision: null,
          memberContentHash: 'a'.repeat(64),
        },
      ],
    };
    const [member] = base.members;
    expect(member).toBeDefined();
    if (!member) {
      throw new Error('The evidence manifest fixture requires one member.');
    }

    expect(buildEvidenceBundleManifestCanonicalString(base)).not.toBe(
      buildEvidenceBundleManifestCanonicalString({
        ...base,
        members: [{ ...member, memberContentHash: 'b'.repeat(64) }],
      }),
    );
  });

  it('serializes every supported revision pin and non-null validity condition', () => {
    const documentId = '0190f000-0000-7000-8000-000000000001';
    const workItemId = '0190f000-0000-7000-8000-000000000002';
    const evidenceBundleId = '0190f000-0000-7000-8000-000000000003';
    const documentRevisionId = '0190f000-0000-7000-8000-000000000004';
    const evidenceBundleRevisionId = '0190f000-0000-7000-8000-000000000005';

    expect(
      buildEvidenceBundleManifestCanonicalString({
        completeness: 'PARTIAL',
        validityConditions: 'Valid only at ambient laboratory conditions.',
        originatingSystem: 'fixture-lab',
        members: [
          {
            memberObjectType: 'Document',
            memberObjectId: documentId,
            pinnedRevision: { kind: 'DOCUMENT_REVISION', revisionId: documentRevisionId },
            memberContentHash: null,
          },
          {
            memberObjectType: 'WorkItem',
            memberObjectId: workItemId,
            pinnedRevision: { kind: 'WORK_ITEM_VERSION', version: 3 },
            memberContentHash: 'a'.repeat(64),
          },
          {
            memberObjectType: 'EvidenceBundle',
            memberObjectId: evidenceBundleId,
            pinnedRevision: {
              kind: 'EVIDENCE_BUNDLE_REV',
              bundleRevisionId: evidenceBundleRevisionId,
            },
            memberContentHash: 'b'.repeat(64),
          },
        ],
      }),
    ).toBe(
      [
        'PARTIAL|Valid only at ambient laboratory conditions.|fixture-lab',
        `Document|${documentId}|DOCUMENT_REVISION:${documentRevisionId}|`,
        `EvidenceBundle|${evidenceBundleId}|EVIDENCE_BUNDLE_REV:${evidenceBundleRevisionId}|${'b'.repeat(64)}`,
        `WorkItem|${workItemId}|WORK_ITEM_VERSION:3|${'a'.repeat(64)}`,
      ].join('\n'),
    );
  });
});
