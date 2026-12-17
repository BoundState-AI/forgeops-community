// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  EndpointRevisionRefSchema,
  RELATIONSHIP_TYPES,
  RelationshipCreateRequestSchema,
  pinRequired,
} from './relationships';

describe('M2.4/M2.5 relationship registry', () => {
  it('contains exactly 22 unique immutable contract entries', () => {
    expect(RELATIONSHIP_TYPES).toHaveLength(22);
    expect(new Set(RELATIONSHIP_TYPES.map((entry) => entry.key)).size).toBe(22);
    expect(RELATIONSHIP_TYPES.find((entry) => entry.key === 'BLOCKED_BY')).toMatchObject({
      canonicalKey: 'BLOCKS',
      inverseKey: 'BLOCKS',
    });
  });

  it('requires pins on every revisioned governance endpoint', () => {
    const revisionedTypes = ['Document', 'WorkItem', 'EvidenceBundle', 'Decision', 'Risk'] as const;
    const governanceTypes = RELATIONSHIP_TYPES.filter((entry) => entry.isGovernanceTraceability);

    fc.assert(
      fc.property(
        fc.constantFrom(...governanceTypes),
        fc.constantFrom(...revisionedTypes),
        fc.constantFrom<'source' | 'target'>('source', 'target'),
        (entry, objectType, side) => {
          expect(pinRequired(entry.key, objectType, side)).toBe(true);
        },
      ),
    );
  });

  it('applies non-governance pin exceptions and explicit registry flags', () => {
    expect(
      pinRequired(
        'NOT_REGISTERED' as (typeof RELATIONSHIP_TYPES)[number]['key'],
        'WorkItem',
        'source',
      ),
    ).toBe(false);
    expect(pinRequired('RELATES_TO', 'Person', 'source')).toBe(false);
    expect(pinRequired('PRODUCES', 'Document', 'target')).toBe(true);
    expect(pinRequired('CONSUMES', 'Document', 'target')).toBe(true);
    expect(pinRequired('PRODUCES', 'WorkItem', 'source')).toBe(false);
    expect(pinRequired('PRODUCES', 'Document', 'source')).toBe(true);
    expect(pinRequired('DEPENDS_ON', 'WorkItem', 'source')).toBe(false);
    expect(pinRequired('DEPENDS_ON', 'WorkItem', 'target')).toBe(false);
    expect(pinRequired('USES_MATERIAL', 'WorkItem', 'source')).toBe(false);
    expect(pinRequired('AFFECTS', 'Decision', 'source')).toBe(true);
    expect(pinRequired('AFFECTS', 'Risk', 'source')).toBe(true);
    expect(pinRequired('AFFECTS', 'WorkItem', 'source')).toBe(false);
    expect(pinRequired('MITIGATES', 'Risk', 'target')).toBe(true);
    expect(pinRequired('DERIVES_FROM', 'ConfigurationBaseline', 'target')).toBe(true);
  });

  it('keeps revision tokens closed and rejects mismatched endpoint pins', () => {
    expect(
      EndpointRevisionRefSchema.safeParse({ kind: 'WORK_ITEM_VERSION', version: 1 }).success,
    ).toBe(true);
    expect(
      EndpointRevisionRefSchema.safeParse({ kind: 'WORK_ITEM_VERSION', version: 0 }).success,
    ).toBe(false);
    expect(
      EndpointRevisionRefSchema.safeParse({
        kind: 'DECISION_REVISION',
        revisionId: '0190f000-0000-7000-8000-000000000010',
      }).success,
    ).toBe(true);
    expect(
      EndpointRevisionRefSchema.safeParse({
        kind: 'CONFIGURATION_BASELINE',
        baselineId: '0190f000-0000-7000-8000-000000000011',
      }).success,
    ).toBe(true);
    expect(RELATIONSHIP_TYPES.find((entry) => entry.key === 'DERIVES_FROM')).toMatchObject({
      allowedSources: ['SourceRequirement', 'TravelerRevision'],
      allowedTargets: ['SourceRequirement', 'Document', 'ConfigurationBaseline'],
      requiredTargetPinTypes: ['Document', 'ConfigurationBaseline'],
    });
    expect(pinRequired('DERIVES_FROM', 'Document', 'target')).toBe(true);
    expect(
      RelationshipCreateRequestSchema.safeParse({
        type: 'IMPLEMENTS',
        source: {
          objectType: 'SourceRequirement',
          objectId: '0190f000-0000-7000-8000-000000000001',
          revision: null,
        },
        target: {
          objectType: 'WorkItem',
          objectId: '0190f000-0000-7000-8000-000000000002',
          revision: { kind: 'DOCUMENT_REVISION', revisionId: 'not-a-uuid' },
        },
      }).success,
    ).toBe(false);
  });
});
