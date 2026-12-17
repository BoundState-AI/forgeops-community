// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

/**
 * §6.7 relationship registry — M2.4 immutable 22-type contract.
 * Single source of truth for both API and web. Mirrored into the migration
 * as immutable data for DB trigger enforcement.
 */

export const RELATIONSHIP_TYPES = [
  // Governance / traceability (the seven §6.7)
  {
    key: 'IMPLEMENTS',
    label: 'implements',
    canonicalKey: 'IMPLEMENTS',
    inverseKey: null,
    allowedSources: ['SourceRequirement'] as const,
    allowedTargets: ['WorkItem'] as const,
    cardinality: 'MANY_TO_MANY' as const,
    cycleConstrained: false,
    isGovernanceTraceability: true,
  },
  {
    key: 'VERIFIES',
    label: 'verifies',
    canonicalKey: 'VERIFIES',
    inverseKey: null,
    allowedSources: ['WorkItem'] as const,
    allowedTargets: ['SourceRequirement'] as const,
    cardinality: 'MANY_TO_MANY' as const,
    cycleConstrained: false,
    isGovernanceTraceability: true,
  },
  {
    key: 'EVIDENCE_FOR',
    label: 'evidence for',
    canonicalKey: 'EVIDENCE_FOR',
    inverseKey: null,
    allowedSources: ['EvidenceRecord', 'EvidenceBundle'] as const,
    allowedTargets: ['SourceRequirement', 'WorkItem', 'Decision', 'Risk'] as const,
    cardinality: 'MANY_TO_MANY' as const,
    cycleConstrained: false,
    isGovernanceTraceability: true,
    requiredTargetPinTypes: ['Decision', 'Risk'] as const,
  },
  {
    key: 'DERIVES_FROM',
    label: 'derived from',
    canonicalKey: 'DERIVES_FROM',
    inverseKey: null,
    // MES3 adds an exact TravelerRevision -> ConfigurationBaseline pair. The
    // service retains the legacy SourceRequirement pairs and rejects cross-pairs.
    allowedSources: ['SourceRequirement', 'TravelerRevision'] as const,
    allowedTargets: ['SourceRequirement', 'Document', 'ConfigurationBaseline'] as const,
    cardinality: 'MANY_TO_ONE' as const,
    cycleConstrained: false,
    isGovernanceTraceability: true,
    requiredTargetPinTypes: ['Document', 'ConfigurationBaseline'] as const,
  },
  {
    key: 'SUPERSEDES',
    label: 'supersedes',
    canonicalKey: 'SUPERSEDES',
    inverseKey: null,
    allowedSources: ['SourceRequirement', 'Document', 'EvidenceBundle'] as const,
    allowedTargets: ['SourceRequirement', 'Document', 'EvidenceBundle'] as const,
    cardinality: 'MANY_TO_MANY' as const,
    cycleConstrained: false,
    isGovernanceTraceability: true,
  },
  {
    key: 'APPROVED_BY',
    label: 'approved by',
    canonicalKey: 'APPROVED_BY',
    inverseKey: null,
    allowedSources: ['WorkItem', 'SourceRequirement', 'Document'] as const,
    allowedTargets: ['Person'] as const,
    cardinality: 'MANY_TO_MANY' as const,
    cycleConstrained: false,
    isGovernanceTraceability: true,
  },
  {
    key: 'REVIEWED_BY',
    label: 'reviewed by',
    canonicalKey: 'REVIEWED_BY',
    inverseKey: null,
    allowedSources: ['WorkItem', 'Document'] as const,
    allowedTargets: ['Person'] as const,
    cardinality: 'MANY_TO_MANY' as const,
    cycleConstrained: false,
    isGovernanceTraceability: true,
  },

  // Dependency / blocking (cycles disallowed)
  {
    key: 'BLOCKS',
    label: 'blocks',
    canonicalKey: 'BLOCKS',
    inverseKey: 'BLOCKED_BY',
    allowedSources: ['WorkItem', 'SourceRequirement'] as const,
    allowedTargets: ['WorkItem', 'SourceRequirement'] as const,
    cardinality: 'MANY_TO_MANY' as const,
    cycleConstrained: true,
    isGovernanceTraceability: false,
  },
  {
    key: 'BLOCKED_BY',
    label: 'blocked by',
    canonicalKey: 'BLOCKS',
    inverseKey: 'BLOCKS',
    allowedSources: ['WorkItem', 'SourceRequirement'] as const,
    allowedTargets: ['WorkItem', 'SourceRequirement'] as const,
    cardinality: 'MANY_TO_MANY' as const,
    cycleConstrained: true,
    isGovernanceTraceability: false,
  },
  {
    key: 'DEPENDS_ON',
    label: 'depends on',
    canonicalKey: 'DEPENDS_ON',
    inverseKey: null,
    allowedSources: ['WorkItem'] as const,
    allowedTargets: ['WorkItem'] as const,
    cardinality: 'MANY_TO_MANY' as const,
    requiresPinnedRevisionOnSource: false,
    requiresPinnedRevisionOnTarget: false,
    cycleConstrained: true,
    isGovernanceTraceability: false,
  },

  // Trace / impact
  {
    key: 'PRODUCES',
    label: 'produces',
    canonicalKey: 'PRODUCES',
    inverseKey: null,
    allowedSources: ['WorkItem'] as const,
    allowedTargets: ['Document', 'EvidenceRecord', 'EvidenceBundle'] as const,
    cardinality: 'MANY_TO_MANY' as const,
    requiredTargetPinTypes: ['Document', 'EvidenceBundle'] as const,
    cycleConstrained: false,
    isGovernanceTraceability: false,
  },
  {
    key: 'CONSUMES',
    label: 'consumes',
    canonicalKey: 'CONSUMES',
    inverseKey: null,
    allowedSources: ['WorkItem'] as const,
    allowedTargets: ['Document', 'EvidenceRecord'] as const,
    cardinality: 'MANY_TO_MANY' as const,
    requiredTargetPinTypes: ['Document'] as const,
    cycleConstrained: false,
    isGovernanceTraceability: false,
  },
  {
    key: 'CONFLICTS_WITH',
    label: 'conflicts with',
    canonicalKey: 'CONFLICTS_WITH',
    inverseKey: null,
    allowedSources: ['WorkItem', 'SourceRequirement'] as const,
    allowedTargets: ['WorkItem', 'SourceRequirement'] as const,
    cardinality: 'MANY_TO_MANY' as const,
    requiresPinnedRevisionOnSource: false,
    requiresPinnedRevisionOnTarget: false,
    cycleConstrained: false,
    isGovernanceTraceability: false,
  },
  {
    key: 'RELATES_TO',
    label: 'relates to',
    canonicalKey: 'RELATES_TO',
    inverseKey: null,
    allowedSources: [
      'WorkItem',
      'SourceRequirement',
      'Document',
      'EvidenceRecord',
      'EvidenceBundle',
      'Decision',
      'Risk',
    ] as const,
    allowedTargets: [
      'WorkItem',
      'SourceRequirement',
      'Document',
      'EvidenceRecord',
      'EvidenceBundle',
      'Decision',
      'Risk',
    ] as const,
    cardinality: 'MANY_TO_MANY' as const,
    requiresPinnedRevisionOnSource: false,
    requiresPinnedRevisionOnTarget: false,
    cycleConstrained: false,
    isGovernanceTraceability: false,
  },

  // Assignment / request
  {
    key: 'ASSIGNED_TO',
    label: 'assigned to',
    canonicalKey: 'ASSIGNED_TO',
    inverseKey: null,
    allowedSources: ['WorkItem'] as const,
    allowedTargets: ['Person'] as const,
    cardinality: 'MANY_TO_MANY' as const,
    requiresPinnedRevisionOnSource: false,
    requiresPinnedRevisionOnTarget: false,
    cycleConstrained: false,
    isGovernanceTraceability: false,
  },
  {
    key: 'REQUESTED_BY',
    label: 'requested by',
    canonicalKey: 'REQUESTED_BY',
    inverseKey: null,
    allowedSources: ['WorkItem'] as const,
    allowedTargets: ['Person'] as const,
    cardinality: 'MANY_TO_ONE' as const,
    requiresPinnedRevisionOnSource: false,
    requiresPinnedRevisionOnTarget: false,
    cycleConstrained: false,
    isGovernanceTraceability: false,
  },

  // Causal / mitigation
  {
    key: 'CAUSED_BY',
    label: 'caused by',
    canonicalKey: 'CAUSED_BY',
    inverseKey: null,
    allowedSources: ['WorkItem'] as const,
    allowedTargets: ['WorkItem', 'SourceRequirement'] as const,
    cardinality: 'MANY_TO_MANY' as const,
    requiresPinnedRevisionOnSource: false,
    requiresPinnedRevisionOnTarget: false,
    cycleConstrained: false,
    isGovernanceTraceability: false,
  },
  {
    key: 'MITIGATES',
    label: 'mitigates',
    canonicalKey: 'MITIGATES',
    inverseKey: null,
    allowedSources: ['WorkItem'] as const,
    allowedTargets: ['WorkItem', 'SourceRequirement', 'Risk'] as const,
    cardinality: 'MANY_TO_MANY' as const,
    requiresPinnedRevisionOnSource: false,
    requiresPinnedRevisionOnTarget: false,
    requiredTargetPinTypes: ['Risk'] as const,
    cycleConstrained: false,
    isGovernanceTraceability: false,
  },

  // Scheduling / material / equipment
  {
    key: 'SCHEDULED_ON',
    label: 'scheduled on',
    canonicalKey: 'SCHEDULED_ON',
    inverseKey: null,
    allowedSources: ['WorkItem'] as const,
    allowedTargets: ['Project'] as const,
    cardinality: 'MANY_TO_ONE' as const,
    requiresPinnedRevisionOnSource: false,
    requiresPinnedRevisionOnTarget: false,
    cycleConstrained: false,
    isGovernanceTraceability: false,
  },
  {
    key: 'USES_MATERIAL',
    label: 'uses material',
    canonicalKey: 'USES_MATERIAL',
    inverseKey: null,
    allowedSources: ['WorkItem', 'EvidenceRecord'] as const,
    allowedTargets: ['EvidenceRecord'] as const,
    cardinality: 'MANY_TO_MANY' as const,
    cycleConstrained: false,
    isGovernanceTraceability: false,
  },
  {
    key: 'USES_EQUIPMENT',
    label: 'uses equipment',
    canonicalKey: 'USES_EQUIPMENT',
    inverseKey: null,
    allowedSources: ['WorkItem', 'EvidenceRecord'] as const,
    allowedTargets: ['EvidenceRecord'] as const,
    cardinality: 'MANY_TO_MANY' as const,
    cycleConstrained: false,
    isGovernanceTraceability: false,
  },

  // M2.5 — Decision and Risk governance/trace links (require revision pins)
  {
    key: 'AFFECTS',
    label: 'affects',
    canonicalKey: 'AFFECTS',
    inverseKey: null,
    allowedSources: ['WorkItem', 'SourceRequirement', 'Decision', 'Risk'] as const,
    allowedTargets: [
      'WorkItem',
      'SourceRequirement',
      'Project',
      'Document',
      'Decision',
      'Risk',
    ] as const,
    cardinality: 'MANY_TO_MANY' as const,
    requiresPinnedRevisionOnSource: false,
    requiresPinnedRevisionOnTarget: false,
    requiredSourcePinTypes: ['Decision', 'Risk'] as const,
    requiredTargetPinTypes: ['Document', 'WorkItem'] as const,
    cycleConstrained: false,
    isGovernanceTraceability: false,
  },
] as const;

export type RelationshipTypeKey = (typeof RELATIONSHIP_TYPES)[number]['key'];

export const RelationshipTypeKeySchema = z.enum([
  'IMPLEMENTS',
  'VERIFIES',
  'EVIDENCE_FOR',
  'DERIVES_FROM',
  'SUPERSEDES',
  'APPROVED_BY',
  'REVIEWED_BY',
  'BLOCKS',
  'BLOCKED_BY',
  'DEPENDS_ON',
  'AFFECTS',
  'PRODUCES',
  'CONSUMES',
  'CONFLICTS_WITH',
  'RELATES_TO',
  'ASSIGNED_TO',
  'REQUESTED_BY',
  'CAUSED_BY',
  'MITIGATES',
  'SCHEDULED_ON',
  'USES_MATERIAL',
  'USES_EQUIPMENT',
]);

export const RELATIONSHIP_TYPE_LABELS: Readonly<Record<RelationshipTypeKey, string>> =
  Object.freeze(
    Object.fromEntries(RELATIONSHIP_TYPES.map((t) => [t.key, t.label])) as Record<
      RelationshipTypeKey,
      string
    >,
  );

export const REVISIONED_ENDPOINT_TYPES = [
  'Document',
  'WorkItem',
  'EvidenceBundle',
  'Decision',
  'Risk',
  'ConfigurationBaseline',
] as const;
export type RevisionedEndpointType = (typeof REVISIONED_ENDPOINT_TYPES)[number];

export const REVISION_PIN_KIND = {
  DOCUMENT_REVISION: 'DOCUMENT_REVISION',
  WORK_ITEM_VERSION: 'WORK_ITEM_VERSION',
  EVIDENCE_BUNDLE_REV: 'EVIDENCE_BUNDLE_REV',
  DECISION_REVISION: 'DECISION_REVISION',
  RISK_REVISION: 'RISK_REVISION',
  CONFIGURATION_BASELINE: 'CONFIGURATION_BASELINE',
} as const;

export type EndpointSide = 'source' | 'target';

type RelationshipTypeEntry = (typeof RELATIONSHIP_TYPES)[number] & {
  requiredSourcePinTypes?: readonly string[];
  requiredTargetPinTypes?: readonly string[];
  requiresPinnedRevisionOnSource?: boolean;
  requiresPinnedRevisionOnTarget?: boolean;
};

export function pinRequired(
  type: RelationshipTypeKey,
  objectType: string,
  side: EndpointSide,
): boolean {
  const def = RELATIONSHIP_TYPES.find((t) => t.key === type) as RelationshipTypeEntry | undefined;
  if (!def) return false;
  if (!REVISIONED_ENDPOINT_TYPES.includes(objectType as RevisionedEndpointType)) return false;

  // Governance/traceability types require pins on revisioned endpoints in canonical direction.
  if (def.isGovernanceTraceability) {
    return true;
  }

  const hasRequiredSource = Array.isArray(def.requiredSourcePinTypes)
    ? def.requiredSourcePinTypes.includes(objectType)
    : false;
  const hasRequiredTarget = Array.isArray(def.requiredTargetPinTypes)
    ? def.requiredTargetPinTypes.includes(objectType)
    : false;

  if (side === 'source' && hasRequiredSource) return true;
  if (side === 'target' && hasRequiredTarget) return true;

  // Explicit per-registry flags override.
  if (side === 'source' && def.requiresPinnedRevisionOnSource === false) return false;
  if (side === 'target' && def.requiresPinnedRevisionOnTarget === false) return false;

  // Default for revisioned endpoints on non-gov types: only if the registry explicitly requires via target list.
  return hasRequiredTarget;
}

export const EndpointRevisionRefSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('DOCUMENT_REVISION'), revisionId: z.uuid() }),
  z.object({ kind: z.literal('WORK_ITEM_VERSION'), version: z.number().int().positive() }),
  z.object({ kind: z.literal('EVIDENCE_BUNDLE_REV'), bundleRevisionId: z.uuid() }),
  z.object({ kind: z.literal('DECISION_REVISION'), revisionId: z.uuid() }),
  z.object({ kind: z.literal('RISK_REVISION'), revisionId: z.uuid() }),
  z.object({ kind: z.literal('CONFIGURATION_BASELINE'), baselineId: z.uuid() }),
]);
export type EndpointRevisionRef = z.infer<typeof EndpointRevisionRefSchema>;

export const RelationshipEndpointObjectTypeSchema = z.enum([
  'SourceRequirement',
  'WorkItem',
  'Document',
  'EvidenceRecord',
  'EvidenceBundle',
  'Person',
  'Project',
  'Decision',
  'Risk',
  'TravelerRevision',
  'ConfigurationBaseline',
]);

export const RelationshipEndpointSchema = z.object({
  objectType: RelationshipEndpointObjectTypeSchema,
  objectId: z.uuid(),
  revision: EndpointRevisionRefSchema.nullable(),
});
export type RelationshipEndpoint = z.infer<typeof RelationshipEndpointSchema>;

export const RelationshipSchema = z
  .object({
    id: z.uuid(),
    organizationId: z.uuid(),
    type: RelationshipTypeKeySchema,
    source: RelationshipEndpointSchema,
    target: RelationshipEndpointSchema,
    createdByPersonId: z.uuid(),
    createdAt: z.iso.datetime(),
    validFrom: z.iso.datetime(),
    validTo: z.iso.datetime().nullable(),
    confidence: z.number().min(0).max(1).nullable(),
    sourceRationale: z.string().min(1).max(4000).nullable(),
    originatingAiExecutionRecordId: z.uuid().nullable().optional(),
    originatingAiProposalId: z.uuid().nullable().optional(),
  })
  .strict()
  .superRefine((value, context) => {
    const hasExecution = value.originatingAiExecutionRecordId != null;
    const hasProposal = value.originatingAiProposalId != null;
    if (hasExecution !== hasProposal) {
      context.addIssue({
        code: 'custom',
        path: ['originatingAiProposalId'],
        message: 'AI relationship provenance fields must be set or cleared together.',
      });
    }
  });
export type Relationship = z.infer<typeof RelationshipSchema>;

export const RelationshipStateEventActionSchema = z.enum(['ACTIVATE', 'RETIRE', 'SUSPEND']);
export type RelationshipStateEventAction = z.infer<typeof RelationshipStateEventActionSchema>;

export const RelationshipStateEventSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  relationshipId: z.uuid(),
  action: RelationshipStateEventActionSchema,
  effectiveAt: z.iso.datetime(),
  actorPersonId: z.uuid(),
  rationale: z.string().min(1).max(2000).nullable(),
  createdAt: z.iso.datetime(),
});
export type RelationshipStateEvent = z.infer<typeof RelationshipStateEventSchema>;

const RelationshipPinDeltaEndpointSchema = z.object({
  expected: EndpointRevisionRefSchema.nullable(),
  current: EndpointRevisionRefSchema.nullable(),
});

export const RelationshipListItemSchema = RelationshipSchema.extend({
  effectiveState: z.enum(['ACTIVE', 'RETIRED', 'SUSPENDED']),
  pinDelta: z
    .object({
      source: RelationshipPinDeltaEndpointSchema.optional(),
      target: RelationshipPinDeltaEndpointSchema.optional(),
    })
    .optional(),
});
export type RelationshipListItem = z.infer<typeof RelationshipListItemSchema>;

export const RelationshipCreateRequestSchema = z.object({
  type: RelationshipTypeKeySchema,
  source: RelationshipEndpointSchema,
  target: RelationshipEndpointSchema,
  validFrom: z.iso.datetime().optional(),
  validTo: z.iso.datetime().nullable().optional(),
  confidence: z.number().min(0).max(1).nullable().optional(),
  sourceRationale: z.string().min(1).max(4000).nullable().optional(),
});
export type RelationshipCreateRequest = z.infer<typeof RelationshipCreateRequestSchema>;

export const RelationshipRetireRequestSchema = z.object({
  rationale: z.string().min(1).max(2000),
});
export type RelationshipRetireRequest = z.infer<typeof RelationshipRetireRequestSchema>;
