// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Module: ForgeOps MES5 Genealogy, As-Built, and Acceptance contracts
 * Purpose: Defines the append-only genealogy, deterministic as-built, and
 * fail-closed acceptance vocabulary for MEX-12..16 and MEX-12A.
 *
 * MES5 is quality traceability. It never represents an ERP inventory write.
 */

import { z } from 'zod';

import { MES0_SYNTHETIC_VISIBILITY, type Mes0Visibility } from './mes0';

export const MES5_CONTRACT_VERSION = 'forgeops-mes5-genealogy/1.0.0' as const;
export const MES5_GENERATOR_VERSION = 'forgeops-mes5-as-built/1.0.0' as const;

const SHA256 = z.string().regex(/^[0-9a-f]{64}$/);
const UUID = z.uuid();
const NON_BLANK = (max: number) => z.string().trim().min(1).max(max);

export const Mes5IdentityKindSchema = z.enum(['SERIALIZED_UNIT', 'LOT_CONTROLLED']);
export type Mes5IdentityKind = z.infer<typeof Mes5IdentityKindSchema>;

export const Mes5GenealogyEdgeTypeSchema = z.enum([
  'ISSUE',
  'SPLIT',
  'MERGE',
  'CONSUME',
  'ASSEMBLE',
  'TRANSFORM',
  'SCRAP',
  'QUARANTINE',
]);
export type Mes5GenealogyEdgeType = z.infer<typeof Mes5GenealogyEdgeTypeSchema>;

export const Mes5IdentityStatusSchema = z.enum([
  'UNISSUED',
  'AVAILABLE',
  'PARTIALLY_CONSUMED',
  'CONSUMED',
  'SCRAPPED',
  'QUARANTINED',
]);
export type Mes5IdentityStatus = z.infer<typeof Mes5IdentityStatusSchema>;

export const Mes5GenealogyFailureCodeSchema = z.enum([
  'SCOPE_MISMATCH',
  'UNKNOWN_IDENTITY',
  'UNISSUED_IDENTITY',
  'CARDINALITY_VIOLATION',
  'DOUBLE_CONSUME',
  'QUANTITY_CONSERVATION',
  'NEGATIVE_REMAINDER',
  'INVALID_SPLIT',
  'INVALID_MERGE',
  'INCOMPATIBLE_UNITS',
  'SCRAPPED_IDENTITY',
  'QUARANTINED_IDENTITY',
  'ERP_WRITE_FORBIDDEN',
  'IDENTITY_REUSE',
  'OPERATION_BINDING_MISSING',
  'UNKNOWN_MARKING',
]);
export type Mes5GenealogyFailureCode = z.infer<typeof Mes5GenealogyFailureCodeSchema>;

export type Mes5Result<T> =
  | { readonly ok: true; readonly value: T }
  | {
      readonly ok: false;
      readonly code: Mes5GenealogyFailureCode;
      readonly message: string;
    };

function ok<T>(value: T): Mes5Result<T> {
  return { ok: true, value };
}

function fail<T>(code: Mes5GenealogyFailureCode, message: string): Mes5Result<T> {
  return { ok: false, code, message };
}

/**
 * Quantities are accepted as JSON numbers at the HTTP boundary for ergonomic
 * synthetic fixtures. The persisted API converts them to PostgreSQL NUMERIC;
 * the shared evaluator uses finite numbers and rejects all non-positive values.
 */
const MES5_NUMERIC_MAX = 100_000_000_000_000;
const Mes5JsonQuantitySchema = (minimum: 'positive' | 'nonnegative') => {
  const finiteQuantity = z.number().finite();
  const boundedQuantity =
    minimum === 'positive' ? finiteQuantity.positive() : finiteQuantity.nonnegative();
  return boundedQuantity.refine(
    (value) =>
      value < MES5_NUMERIC_MAX &&
      Math.abs(value * 1_000_000 - Math.round(value * 1_000_000)) < 0.000001,
    'Quantity must fit NUMERIC(20,6).',
  );
};

export const Mes5QuantitySchema = z.union([
  Mes5JsonQuantitySchema('positive'),
  z
    .string()
    .trim()
    .regex(/^(?:0|[1-9]\d{0,13})(?:\.\d{1,6})?$/)
    .refine((value) => Number(value) > 0, 'Quantity must be positive.'),
]);
export type Mes5Quantity = z.infer<typeof Mes5QuantitySchema>;

const Mes5NonNegativeQuantitySchema = z.union([
  Mes5JsonQuantitySchema('nonnegative'),
  z
    .string()
    .trim()
    .regex(/^(?:0|[1-9]\d{0,13})(?:\.\d{1,6})?$/)
    .refine((value) => Number(value) >= 0, 'Quantity must be non-negative.')
    .transform((value) => Number(value)),
]);

export function mes5QuantityNumber(value: Mes5Quantity): number {
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    throw new Error('MES5 quantities must be finite and positive.');
  }
  return numeric;
}

export function mes5QuantityText(value: number): string {
  if (
    !Number.isFinite(value) ||
    value < 0 ||
    value >= MES5_NUMERIC_MAX ||
    Math.abs(value * 1_000_000 - Math.round(value * 1_000_000)) >= 0.000001
  ) {
    throw new Error('MES5 quantities must fit NUMERIC(20,6) and be non-negative.');
  }
  return value.toFixed(6).replace(/0+$/, '').replace(/\.$/, '') || '0';
}

export const Mes5IdentitySchema = z
  .object({
    kind: z.literal('MES5_IDENTITY'),
    contractVersion: z.literal(MES5_CONTRACT_VERSION),
    id: UUID,
    organizationId: UUID,
    projectId: UUID,
    displayId: NON_BLANK(120),
    identityKind: Mes5IdentityKindSchema,
    quantityUnit: NON_BLANK(20),
    issuedQuantity: z.number().finite().nonnegative(),
    remainingQuantity: z.number().finite().nonnegative(),
    consumedQuantity: z.number().finite().nonnegative(),
    transferredQuantity: z.number().finite().nonnegative(),
    scrappedQuantity: z.number().finite().nonnegative(),
    quarantinedQuantity: z.number().finite().nonnegative(),
    status: Mes5IdentityStatusSchema,
    serializedUnitIdentityId: UUID.nullable(),
    travelerInstanceId: UUID.nullable(),
    feedstockLotId: UUID.nullable(),
    marking: z.unknown(),
    markingKnown: z.boolean(),
    derivedFromGenealogy: z.boolean().default(false),
    visibility: z.unknown(),
  })
  .superRefine((identity, context) => {
    if (identity.identityKind === 'SERIALIZED_UNIT' && ![0, 1].includes(identity.issuedQuantity)) {
      context.addIssue({
        code: 'custom',
        path: ['issuedQuantity'],
        message: 'A serialized identity issues zero or one instance.',
      });
    }
    if (
      identity.identityKind === 'SERIALIZED_UNIT' &&
      ![0, 1].includes(identity.remainingQuantity)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['remainingQuantity'],
        message: 'A serialized identity has zero or one remaining.',
      });
    }
    if (
      identity.identityKind === 'SERIALIZED_UNIT' &&
      identity.issuedQuantity === 1 &&
      identity.serializedUnitIdentityId === null
    ) {
      context.addIssue({
        code: 'custom',
        path: ['serializedUnitIdentityId'],
        message: 'A serialized identity must bind to the MES3 serial.',
      });
    }
    if (
      identity.identityKind === 'LOT_CONTROLLED' &&
      identity.issuedQuantity > 0 &&
      identity.feedstockLotId === null &&
      !identity.derivedFromGenealogy
    ) {
      context.addIssue({
        code: 'custom',
        path: ['feedstockLotId'],
        message: 'A lot-controlled identity must bind to a feedstock lot.',
      });
    }
    if (identity.remainingQuantity > identity.issuedQuantity) {
      context.addIssue({
        code: 'custom',
        path: ['remainingQuantity'],
        message: 'Remaining quantity cannot exceed issued quantity.',
      });
    }
  });
export type Mes5Identity = z.infer<typeof Mes5IdentitySchema>;

export type Mes5LedgerIdentity = Pick<
  Mes5Identity,
  | 'id'
  | 'organizationId'
  | 'projectId'
  | 'identityKind'
  | 'quantityUnit'
  | 'issuedQuantity'
  | 'remainingQuantity'
  | 'consumedQuantity'
  | 'transferredQuantity'
  | 'scrappedQuantity'
  | 'quarantinedQuantity'
  | 'serializedUnitIdentityId'
  | 'feedstockLotId'
  | 'markingKnown'
>;

export type Mes5QuantityLedger = Readonly<Record<string, Mes5LedgerIdentity>>;

const Mes5GenealogyEventFieldsSchema = z.object({
  kind: z.literal('MES5_GENEALOGY_EVENT'),
  id: UUID,
  organizationId: UUID,
  projectId: UUID,
  edgeType: Mes5GenealogyEdgeTypeSchema,
  ancestorIdentityId: UUID.nullable(),
  ancestorIdentityIds: z.array(UUID).min(2).max(100).optional(),
  ancestorQuantities: z.array(Mes5QuantitySchema).min(2).max(100).optional(),
  descendantIdentityId: UUID.nullable(),
  operationInstanceId: UUID.nullable(),
  quantity: Mes5QuantitySchema,
  quantityUnit: NON_BLANK(20),
  erpInventoryDecrement: z.literal(false),
  actorPersonId: UUID,
  actorSessionId: UUID,
  commitTime: z.iso.datetime({ offset: true }),
  sourceDigestSha256: SHA256,
});

type Mes5GenealogyEventIssue = { path: Array<string | number>; message: string };

function mes5GenealogyEventIssues(
  event: z.infer<typeof Mes5GenealogyEventFieldsSchema>,
  requireMultipleMergeAncestors: boolean,
): Mes5GenealogyEventIssue[] {
  const issues: Mes5GenealogyEventIssue[] = [];
  const ancestorIds =
    event.ancestorIdentityIds ??
    (event.ancestorIdentityId === null ? [] : [event.ancestorIdentityId]);
  const ancestorRequired = event.edgeType !== 'ISSUE';
  const descendantRequired = [
    'ISSUE',
    'SPLIT',
    'MERGE',
    'CONSUME',
    'ASSEMBLE',
    'TRANSFORM',
  ].includes(event.edgeType);
  if (ancestorRequired && ancestorIds.length === 0)
    issues.push({
      path: ['ancestorIdentityId'],
      message: 'This genealogy edge requires an ancestor.',
    });
  if (!ancestorRequired && ancestorIds.length > 0)
    issues.push({
      path: ['ancestorIdentityId'],
      message: 'Issue edges cannot have an ancestor.',
    });
  if (
    requireMultipleMergeAncestors &&
    ['MERGE', 'ASSEMBLE'].includes(event.edgeType) &&
    ancestorIds.length < 2
  )
    issues.push({
      path: ['ancestorIdentityIds'],
      message: 'Merge and assemble edges require at least two ancestors.',
    });
  if (!['MERGE', 'ASSEMBLE'].includes(event.edgeType) && ancestorIds.length > 1)
    issues.push({
      path: ['ancestorIdentityIds'],
      message: 'Only merge and assemble edges can have multiple ancestors.',
    });
  if (
    event.ancestorQuantities &&
    (!event.ancestorIdentityIds ||
      event.ancestorQuantities.length !== event.ancestorIdentityIds.length)
  )
    issues.push({
      path: ['ancestorQuantities'],
      message: 'Ancestor quantities must align with ancestor identities.',
    });
  if (new Set(ancestorIds).size !== ancestorIds.length)
    issues.push({
      path: ['ancestorIdentityIds'],
      message: 'A genealogy operation cannot repeat an ancestor identity.',
    });
  if (descendantRequired && event.descendantIdentityId === null)
    issues.push({
      path: ['descendantIdentityId'],
      message: 'This genealogy edge requires a descendant.',
    });
  if (['SCRAP', 'QUARANTINE'].includes(event.edgeType) && event.descendantIdentityId !== null)
    issues.push({
      path: ['descendantIdentityId'],
      message: 'Scrap and quarantine edges cannot create a descendant.',
    });
  return issues;
}

export const Mes5GenealogyEventSchema = Mes5GenealogyEventFieldsSchema.superRefine(
  (event, context) => {
    for (const issue of mes5GenealogyEventIssues(event, true))
      context.addIssue({ code: 'custom', ...issue });
  },
);
export type Mes5GenealogyEvent = z.infer<typeof Mes5GenealogyEventSchema>;

/** One normalized append-only row; multi-source cardinality lives on the operation event. */
export const Mes5PersistedGenealogyEdgeSchema = Mes5GenealogyEventFieldsSchema.superRefine(
  (event, context) => {
    for (const issue of mes5GenealogyEventIssues(event, false))
      context.addIssue({ code: 'custom', ...issue });
  },
);
export const Mes5IdentityCreateRequestSchema = z
  .object({
    identityKind: Mes5IdentityKindSchema,
    displayId: NON_BLANK(120),
    quantityUnit: NON_BLANK(20),
    issuedQuantity: Mes5NonNegativeQuantitySchema.default(0),
    serializedUnitIdentityId: UUID.optional(),
    travelerInstanceId: UUID.optional(),
    feedstockLotId: UUID.optional(),
    marking: z.unknown().optional(),
    markingKnown: z.boolean().default(true),
  })
  .strict()
  .superRefine((input, context) => {
    if (input.identityKind === 'SERIALIZED_UNIT') {
      if (
        input.issuedQuantity > 0 &&
        (!input.serializedUnitIdentityId || !input.travelerInstanceId)
      ) {
        context.addIssue({
          code: 'custom',
          message: 'Serialized identities require the MES3 serial and traveler instance.',
        });
      }
      if (input.issuedQuantity !== 0 && input.issuedQuantity !== 1) {
        context.addIssue({
          code: 'custom',
          path: ['issuedQuantity'],
          message: 'Serialized identities issue quantity one.',
        });
      }
    }
    if (
      input.identityKind === 'LOT_CONTROLLED' &&
      input.issuedQuantity > 0 &&
      !input.feedstockLotId
    ) {
      context.addIssue({
        code: 'custom',
        path: ['feedstockLotId'],
        message: 'Lot-controlled identities require a feedstock lot.',
      });
    }
    if (input.issuedQuantity === 0 && !input.markingKnown) {
      context.addIssue({
        code: 'custom',
        path: ['markingKnown'],
        message: 'An output identity cannot begin with unknown marking.',
      });
    }
  });
export type Mes5IdentityCreateRequest = z.infer<typeof Mes5IdentityCreateRequestSchema>;

export const Mes5GenealogyCommandSchema = z
  .object({
    edgeType: Mes5GenealogyEdgeTypeSchema,
    ancestorIdentityId: UUID.nullable().optional(),
    ancestorIdentityIds: z.array(UUID).min(2).max(100).optional(),
    ancestorQuantities: z.array(Mes5QuantitySchema).min(2).max(100).optional(),
    descendantIdentityId: UUID.nullable().optional(),
    quantity: Mes5QuantitySchema,
    quantityUnit: NON_BLANK(20),
    operationInstanceId: UUID.nullable().optional(),
    evidenceRecordIds: z.array(UUID).max(200).default([]),
    outputIdentity: Mes5IdentityCreateRequestSchema.optional(),
  })
  .strict()
  .superRefine((command, context) => {
    const ancestorIds =
      command.ancestorIdentityIds ??
      (command.ancestorIdentityId ? [command.ancestorIdentityId] : []);
    if (command.edgeType !== 'ISSUE' && ancestorIds.length === 0) {
      context.addIssue({
        code: 'custom',
        path: ['ancestorIdentityId'],
        message: 'This genealogy edge requires an ancestor.',
      });
    }
    if (command.edgeType === 'ISSUE' && ancestorIds.length > 0) {
      context.addIssue({
        code: 'custom',
        path: ['ancestorIdentityId'],
        message: 'Issue edges cannot have an ancestor.',
      });
    }
    if (['MERGE', 'ASSEMBLE'].includes(command.edgeType) && ancestorIds.length < 2) {
      context.addIssue({
        code: 'custom',
        path: ['ancestorIdentityIds'],
        message: 'Merge and assemble edges require at least two ancestors.',
      });
    }
    if (!['MERGE', 'ASSEMBLE'].includes(command.edgeType) && ancestorIds.length > 1) {
      context.addIssue({
        code: 'custom',
        path: ['ancestorIdentityIds'],
        message: 'Only merge and assemble edges can have multiple ancestors.',
      });
    }
    if (
      command.ancestorQuantities &&
      (!command.ancestorIdentityIds ||
        command.ancestorQuantities.length !== command.ancestorIdentityIds.length)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['ancestorQuantities'],
        message: 'Ancestor quantities must align with ancestor identities.',
      });
    }
    if (new Set(ancestorIds).size !== ancestorIds.length) {
      context.addIssue({
        code: 'custom',
        path: ['ancestorIdentityIds'],
        message: 'A genealogy operation cannot repeat an ancestor identity.',
      });
    }
  });
export type Mes5GenealogyCommand = z.infer<typeof Mes5GenealogyCommandSchema>;

export const Mes5AsBuiltSourceRefSchema = z.object({
  sourceType: NON_BLANK(100),
  sourceId: UUID,
  sourceDigestSha256: SHA256,
});
export type Mes5AsBuiltSourceRef = z.infer<typeof Mes5AsBuiltSourceRefSchema>;

export const Mes5AsBuiltManifestSchema = z.object({
  contractVersion: z.literal(MES5_CONTRACT_VERSION),
  artifactKind: z.literal('MES5_AS_BUILT'),
  travelerInstanceId: UUID,
  organizationId: UUID,
  projectId: UUID,
  cutoff: z.iso.datetime({ offset: true }),
  sourceRecords: z.array(Mes5AsBuiltSourceRefSchema),
  evidenceLinks: z.array(z.object({ evidenceRecordId: UUID, contentHash: SHA256 })),
  marking: z.unknown(),
  markingKnown: z.boolean(),
  acceptance: z.object({ accepted: z.boolean(), reasonCodes: z.array(NON_BLANK(80)) }),
});
export type Mes5AsBuiltManifest = z.infer<typeof Mes5AsBuiltManifestSchema>;

export const Mes5AsBuiltDocumentSchema = z.object({
  manifest: Mes5AsBuiltManifestSchema,
  traveler: z.unknown(),
  execution: z.unknown(),
  genealogy: z.unknown(),
  quality: z.unknown(),
  evidence: z.unknown(),
});
export type Mes5AsBuiltDocument = z.infer<typeof Mes5AsBuiltDocumentSchema>;

export const Mes5AcceptanceReasonCodeSchema = z.enum([
  'TRAVELER_INCOMPLETE',
  'OPERATION_MISSING',
  'OPERATION_INCOMPLETE',
  'BUYOFF_MISSING',
  'BUYOFF_INDEPENDENCE',
  'NCR_OPEN',
  'NCR_UNAUTHORIZED_AS_IS',
  'EVIDENCE_UNVERIFIED',
  'RECORD_HOLD_OPEN',
  'PHYSICAL_QUARANTINE_OPEN',
  'SCRAP_REJECTED',
  'MARKING_UNKNOWN',
  'CORRECTION_IMPACT_UNRESOLVED',
  'GENEALOGY_INVALID',
  'IDENTITY_UNISSUED',
  'SCOPE_MISMATCH',
  'UNKNOWN_SOURCE',
]);
export type Mes5AcceptanceReasonCode = z.infer<typeof Mes5AcceptanceReasonCodeSchema>;

export const Mes5AcceptanceReasonSchema = z.object({
  code: Mes5AcceptanceReasonCodeSchema,
  message: NON_BLANK(500),
  subjectId: UUID.nullable(),
});
export type Mes5AcceptanceReason = z.infer<typeof Mes5AcceptanceReasonSchema>;

export const Mes5AcceptanceResultSchema = z.object({
  contractVersion: z.literal(MES5_CONTRACT_VERSION),
  travelerInstanceId: UUID,
  organizationId: UUID,
  projectId: UUID,
  evaluatedAt: z.iso.datetime({ offset: true }),
  cutoff: z.iso.datetime({ offset: true }),
  accepted: z.boolean(),
  reasons: z.array(Mes5AcceptanceReasonSchema),
  sourceDigestSha256: SHA256,
  issuedArtifactId: UUID.nullable(),
});
export type Mes5AcceptanceResult = z.infer<typeof Mes5AcceptanceResultSchema>;

export const Mes5AcceptanceRequestSchema = z
  .object({ cutoff: z.iso.datetime({ offset: true }).optional() })
  .strict();
export type Mes5AcceptanceRequest = z.infer<typeof Mes5AcceptanceRequestSchema>;

export const Mes5AsBuiltExportRequestSchema = z
  .object({ cutoff: z.iso.datetime({ offset: true }).optional() })
  .strict();
export type Mes5AsBuiltExportRequest = z.infer<typeof Mes5AsBuiltExportRequestSchema>;

export const MES5_SYNTHETIC_VISIBILITY: Mes0Visibility = MES0_SYNTHETIC_VISIBILITY;

function identityFailure(
  code: Mes5GenealogyFailureCode,
  message: string,
): Mes5Result<Mes5LedgerIdentity> {
  return fail(code, message);
}

function cloneLedger(ledger: Mes5QuantityLedger): Record<string, Mes5LedgerIdentity> {
  return Object.fromEntries(Object.entries(ledger).map(([id, identity]) => [id, { ...identity }]));
}

function requireIdentity(
  ledger: Mes5QuantityLedger,
  id: string | null,
): Mes5Result<Mes5LedgerIdentity> {
  if (id === null || ledger[id] === undefined)
    return identityFailure(
      'UNKNOWN_IDENTITY',
      'The genealogy identity is not registered in this tenant/project.',
    );
  return ok(ledger[id]);
}

function assertQuantityConservation(identity: Mes5LedgerIdentity): Mes5Result<true> {
  const accounted =
    identity.remainingQuantity +
    identity.consumedQuantity +
    identity.transferredQuantity +
    identity.scrappedQuantity +
    identity.quarantinedQuantity;
  if ([identity.issuedQuantity, accounted].some((value) => value < 0))
    return fail('NEGATIVE_REMAINDER', 'MES5 quantity ledgers cannot contain negative balances.');
  if (Math.abs(identity.issuedQuantity - accounted) > 0.0000005)
    return fail(
      'QUANTITY_CONSERVATION',
      'Issued quantity must equal remaining, consumed, transferred, scrapped, and quarantined quantity.',
    );
  if (identity.identityKind === 'SERIALIZED_UNIT' && ![0, 1].includes(identity.remainingQuantity))
    return fail(
      'CARDINALITY_VIOLATION',
      'A serialized identity can have only zero or one remaining instance.',
    );
  return ok(true);
}

function requireUnits(identity: Mes5LedgerIdentity, unit: string): Mes5Result<true> {
  return identity.quantityUnit === unit
    ? ok(true)
    : fail(
        'INCOMPATIBLE_UNITS',
        `Quantity unit '${unit}' does not match identity unit '${identity.quantityUnit}'.`,
      );
}

function requireAvailable(identity: Mes5LedgerIdentity, quantity: number): Mes5Result<true> {
  if (identity.markingKnown === false)
    return fail('UNKNOWN_MARKING', 'Unknown marking cannot enter genealogy.');
  if (identity.issuedQuantity <= 0)
    return fail('UNISSUED_IDENTITY', 'An unissued identity cannot enter genealogy.');
  if (identity.scrappedQuantity > 0)
    return fail('SCRAPPED_IDENTITY', 'A scrapped identity cannot be consumed or transformed.');
  if (identity.quarantinedQuantity > 0)
    return fail(
      'QUARANTINED_IDENTITY',
      'A quarantined identity cannot be consumed or transformed.',
    );
  if (identity.identityKind === 'SERIALIZED_UNIT' && identity.consumedQuantity > 0)
    return fail('DOUBLE_CONSUME', 'A serialized identity cannot be consumed twice.');
  if (identity.remainingQuantity <= 0)
    return fail('UNISSUED_IDENTITY', 'The identity has no remaining quantity.');
  if (quantity > identity.remainingQuantity + 0.0000005)
    return fail('QUANTITY_CONSERVATION', 'The genealogy edge exceeds the remaining quantity.');
  return ok(true);
}

export function evaluateMes5Genealogy(
  ledger: Mes5QuantityLedger,
  event: Mes5GenealogyEvent,
): Mes5Result<Mes5QuantityLedger> {
  const parsed = Mes5GenealogyEventSchema.safeParse(event);
  if (!parsed.success)
    return fail(
      'UNKNOWN_IDENTITY',
      parsed.error.issues[0]?.message ?? 'Malformed MES5 genealogy event.',
    );
  const next = cloneLedger(ledger);
  const ancestorIds =
    parsed.data.ancestorIdentityIds ??
    (parsed.data.ancestorIdentityId === null ? [] : [parsed.data.ancestorIdentityId]);
  const destination = requireIdentity(next, parsed.data.descendantIdentityId);

  if (parsed.data.edgeType === 'ISSUE') {
    if (ancestorIds.length > 0)
      return fail('IDENTITY_REUSE', 'Issue edges cannot consume an ancestor identity.');
    if (!destination.ok) return destination;
    if (!parsed.data.descendantIdentityId)
      return fail('UNKNOWN_IDENTITY', 'Issue requires a destination identity.');
    const identity = destination.value;
    const quantity = mes5QuantityNumber(parsed.data.quantity);
    const unit = requireUnits(identity, parsed.data.quantityUnit);
    if (!unit.ok) return unit;
    if (
      identity.identityKind === 'SERIALIZED_UNIT' &&
      (quantity !== 1 || identity.issuedQuantity > 0)
    )
      return fail(
        'CARDINALITY_VIOLATION',
        'A serialized identity can be issued only once at quantity one.',
      );
    if (identity.identityKind === 'LOT_CONTROLLED' && identity.issuedQuantity > 0)
      return fail('IDENTITY_REUSE', 'An identity can be issued only once.');
    identity.issuedQuantity += quantity;
    identity.remainingQuantity += quantity;
    const conservation = assertQuantityConservation(identity);
    return conservation.ok ? ok(next) : conservation;
  }

  if (ancestorIds.length === 0)
    return fail('UNKNOWN_IDENTITY', 'This genealogy edge requires an ancestor identity.');
  if (new Set(ancestorIds).size !== ancestorIds.length)
    return fail('IDENTITY_REUSE', 'A genealogy operation cannot repeat an ancestor identity.');
  if (!['MERGE', 'ASSEMBLE'].includes(parsed.data.edgeType) && ancestorIds.length > 1) {
    return fail('INVALID_MERGE', 'Only merge and assemble edges can have multiple ancestors.');
  }

  const sources: Mes5LedgerIdentity[] = [];
  for (const ancestorId of ancestorIds) {
    const source = requireIdentity(next, ancestorId);
    if (!source.ok) return source;
    if (source.value.id === parsed.data.descendantIdentityId)
      return fail(
        'QUANTITY_CONSERVATION',
        'A genealogy edge cannot use the same identity on both sides.',
      );
    const unit = requireUnits(source.value, parsed.data.quantityUnit);
    if (!unit.ok) return unit;
    sources.push(source.value);
  }
  const primarySource = sources[0];
  if (primarySource === undefined)
    return fail('UNKNOWN_IDENTITY', 'This genealogy edge requires an ancestor identity.');
  const quantities =
    parsed.data.ancestorQuantities?.map(mes5QuantityNumber) ??
    sources.map(() => mes5QuantityNumber(parsed.data.quantity));

  if (['SPLIT', 'MERGE', 'TRANSFORM'].includes(parsed.data.edgeType) && !destination.ok)
    return destination;
  if (['SPLIT', 'MERGE', 'TRANSFORM'].includes(parsed.data.edgeType) && destination.ok) {
    const destinationUnit = requireUnits(destination.value, parsed.data.quantityUnit);
    if (!destinationUnit.ok) return destinationUnit;
    if (destination.value.markingKnown === false)
      return fail('UNKNOWN_MARKING', 'Unknown output marking fails closed.');
  }

  for (const [index, source] of sources.entries()) {
    if (
      ['CONSUME', 'ASSEMBLE', 'SPLIT', 'MERGE', 'TRANSFORM', 'SCRAP', 'QUARANTINE'].includes(
        parsed.data.edgeType,
      )
    ) {
      const available = requireAvailable(
        source,
        quantities[index] ?? mes5QuantityNumber(parsed.data.quantity),
      );
      if (!available.ok) return available;
    }
  }

  if (parsed.data.edgeType === 'CONSUME' || parsed.data.edgeType === 'ASSEMBLE') {
    if (!destination.ok || destination.value.issuedQuantity <= 0)
      return fail('UNISSUED_IDENTITY', 'A consume or assemble result must be an issued identity.');
    if (destination.value.markingKnown === false)
      return fail('UNKNOWN_MARKING', 'An unknown-marking result cannot receive genealogy.');
    for (const [index, source] of sources.entries()) {
      const quantity = quantities[index] ?? mes5QuantityNumber(parsed.data.quantity);
      source.remainingQuantity -= quantity;
      source.consumedQuantity += quantity;
    }
  } else if (parsed.data.edgeType === 'SPLIT' || parsed.data.edgeType === 'MERGE') {
    if (!destination.ok) return destination;
    if (destination.value.issuedQuantity > 0)
      return fail(
        parsed.data.edgeType === 'SPLIT' ? 'INVALID_SPLIT' : 'INVALID_MERGE',
        'Split and merge outputs must be newly issued identities.',
      );
    if (['MERGE', 'ASSEMBLE'].includes(parsed.data.edgeType) && sources.length < 2)
      return fail(
        parsed.data.edgeType === 'MERGE' ? 'INVALID_MERGE' : 'CARDINALITY_VIOLATION',
        'A merge or assemble must combine at least two source identities.',
      );
    for (const [index, source] of sources.entries()) {
      const quantity = quantities[index] ?? mes5QuantityNumber(parsed.data.quantity);
      source.remainingQuantity -= quantity;
      source.transferredQuantity += quantity;
      destination.value.issuedQuantity += quantity;
      destination.value.remainingQuantity += quantity;
    }
  } else if (parsed.data.edgeType === 'TRANSFORM') {
    if (!destination.ok) return destination;
    if (destination.value.issuedQuantity > 0)
      return fail('IDENTITY_REUSE', 'A transform output identity may not already be issued.');
    const quantity = quantities[0] ?? mes5QuantityNumber(parsed.data.quantity);
    primarySource.remainingQuantity -= quantity;
    primarySource.transferredQuantity += quantity;
    destination.value.issuedQuantity += quantity;
    destination.value.remainingQuantity += quantity;
  } else if (parsed.data.edgeType === 'SCRAP' || parsed.data.edgeType === 'QUARANTINE') {
    const quantity = quantities[0] ?? mes5QuantityNumber(parsed.data.quantity);
    primarySource.remainingQuantity -= quantity;
    if (parsed.data.edgeType === 'SCRAP') primarySource.scrappedQuantity += quantity;
    else primarySource.quarantinedQuantity += quantity;
  } else {
    return fail('IDENTITY_REUSE', `Unsupported MES5 genealogy edge '${parsed.data.edgeType}'.`);
  }

  const identitiesToCheck = [...sources, destination.ok ? destination.value : null];
  for (const identity of identitiesToCheck) {
    if (identity !== null) {
      const conservation = assertQuantityConservation(identity);
      if (!conservation.ok) return conservation;
    }
  }
  return ok(next);
}

export function mes5IdentityStatus(
  identity: Pick<
    Mes5LedgerIdentity,
    'issuedQuantity' | 'remainingQuantity' | 'scrappedQuantity' | 'quarantinedQuantity'
  >,
): Mes5IdentityStatus {
  if (identity.issuedQuantity === 0) return 'UNISSUED';
  if (identity.scrappedQuantity > 0 && identity.remainingQuantity === 0) return 'SCRAPPED';
  if (identity.quarantinedQuantity > 0 && identity.remainingQuantity === 0) return 'QUARANTINED';
  if (identity.remainingQuantity === 0) return 'CONSUMED';
  if (identity.remainingQuantity < identity.issuedQuantity) return 'PARTIALLY_CONSUMED';
  return 'AVAILABLE';
}

export function assertMes5QuantityConservation(ledger: Mes5QuantityLedger): Mes5Result<true> {
  for (const identity of Object.values(ledger)) {
    const result = assertQuantityConservation(identity);
    if (!result.ok) return result;
  }
  return ok(true);
}
