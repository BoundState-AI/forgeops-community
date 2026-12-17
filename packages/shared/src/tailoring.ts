// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

/**
 * The Requirements Tailoring and Gap Analysis Workbench — contracts ([D-0042]).
 *
 * Generic by construction. Nothing here may name a standard, a customer, a
 * programme, or a fixed set of tailoring codes: the first corpus is
 * NASA-STD-6030, but a schema that knows that is a schema that serves one
 * customer. Source tags are opaque strings, tailoring vocabularies are data, and
 * the modal verb is stored as the source wrote it.
 */

/**
 * Where a stored value came from.
 *
 * Load-bearing rather than descriptive: [D-0042] requires that any normalized
 * classification be an *attributed* interpretation, and attribution is
 * impossible without recording origin at the point of storage. T1 admits the
 * two human-attributable origins. [D-0047] admits `MODEL_EXTRACTED` for rows
 * promoted from a verified extraction candidate after human disposition —
 * never as a silent rewrite of human authorship. `MODEL_PROPOSED` remains
 * reserved for assistant-side proposals and is not a SourceRequirement origin.
 */
export const ProvenanceSchema = z.enum(['HUMAN_ENTERED', 'STRUCTURED_IMPORT', 'MODEL_EXTRACTED']);
export type Provenance = z.infer<typeof ProvenanceSchema>;

/**
 * Where a requirement sits in its source document.
 *
 * Deliberately open. Every corpus addresses itself differently — clause numbers,
 * page and paragraph, an internal tag scheme — and a fixed shape here would
 * force one corpus's addressing onto every other, or quietly discard the parts
 * that do not fit. `page` and `section` are named because they are near
 * universal and worth querying; everything else the corpus supplies is preserved
 * verbatim in `additional`.
 *
 * This is the one place in the model where an open surface is correct, so the
 * usual `extra="forbid"` instinct does not apply. Discarding a corpus's own
 * addressing would break the trace claim the product exists to make.
 */
/** PostgreSQL INTEGER is signed 32-bit; keep transport and storage aligned. */
const LocatorPageSchema = z.number().int().positive().max(2_147_483_647).nullable().default(null);

/** Structural kinds accepted as persisted requirement rows. */
export const SourceRequirementStructuralKindSchema = z.enum(['CLAUSE', 'LIST_ITEM', 'TABLE_ROW']);
export type SourceRequirementStructuralKind = z.infer<typeof SourceRequirementStructuralKindSchema>;

/** Prepared ingestion may identify non-requirement structure so it is excluded. */
export const ImportStructuralKindSchema = z.enum([
  'CLAUSE',
  'LIST_ITEM',
  'TABLE_ROW',
  'NOTE',
  'EXAMPLE',
  'CAPTION',
]);
export type ImportStructuralKind = z.infer<typeof ImportStructuralKindSchema>;

const LocatorOffsetSchema = z
  .number()
  .int()
  .nonnegative()
  .max(2_147_483_647)
  .nullable()
  .default(null);
const LocatorLineSchema = z.number().int().positive().max(2_147_483_647).nullable().default(null);

export const RequirementLocatorSchema = z.object({
  page: LocatorPageSchema,
  section: z.string().trim().min(1).max(120).nullable().default(null),
  // These fields were added after the original locator contract. Keep them
  // optional at the transport boundary so existing citations and fixtures can
  // still be read; persisted requirement rows are normalized to CLAUSE/nulls
  // by the store and database defaults.
  structuralKind: SourceRequirementStructuralKindSchema.optional(),
  offsetStart: LocatorOffsetSchema.optional(),
  offsetEnd: LocatorOffsetSchema.optional(),
  lineStart: LocatorLineSchema.optional(),
  lineEnd: LocatorLineSchema.optional(),
  additional: z.record(z.string(), z.string()).default({}),
});
export type RequirementLocator = z.infer<typeof RequirementLocatorSchema>;

/**
 * A requirement as the source states it.
 *
 * `verbatimText` is the product's foundation: every downstream claim is a claim
 * about these words. It is immutable from creation and never normalized, never
 * cleaned up, never rewritten — including by a model. That rule is enforced in
 * the database, not here, because a schema constrains one caller and a trigger
 * constrains all of them.
 */
export const SourceRequirementSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  /** The immutable source revision these words belong to. */
  documentRevisionId: z.uuid(),
  /**
   * The corpus's own identifier, held **opaquely**.
   *
   * Never parsed, never validated against a pattern, never assumed to encode
   * hierarchy. One corpus writes `AMR-51(e)`, another `4.2.1`, another
   * `REQ_0007`; a tool that understands the first is a tool for one customer.
   * Structure lives in `parentId`, which is explicit.
   */
  sourceTag: z.string().trim().min(1).max(200),
  /** Exact source wording. Never normalized. */
  verbatimText: z.string().min(1),
  /**
   * The modal verb **as it appears** — "shall", "should", "must", "will", or
   * whatever the source used, in the source's own casing.
   *
   * [D-0042]: `shall / should / may / can` is not a universal enum. Standards
   * differ, contracts differ, translations differ, and older documents use forms
   * no modern style guide admits. Storing the observed token keeps the record
   * true; classifying it into a normativity scale is an interpretation, and
   * interpretations are attributed and stored separately.
   */
  sourceModality: z.string().trim().min(1).max(40).nullable(),
  locator: RequirementLocatorSchema,
  /** Decomposition. A compound clause is a parent with children. */
  parentId: z.uuid().nullable(),
  /** Stable ordering within a revision, as imported. */
  ordinal: z.number().int().nonnegative(),
  provenance: ProvenanceSchema,
  createdAt: z.iso.datetime(),
});
export type SourceRequirement = z.infer<typeof SourceRequirementSchema>;

/**
 * One row of an import file, before it becomes a requirement.
 *
 * Separate from `SourceRequirementSchema` because an import row is a claim and a
 * requirement is a record: the row has no identity, no tenant and no ordinal
 * until the importer assigns them, and it addresses its parent by the source's
 * own tag rather than by a UUID that does not exist yet.
 */
export const RequirementImportRowSchema = z.object({
  /**
   * Trimmed, unlike `verbatimText`. A tag is an identifier used to match parents
   * and to cite rows; surrounding whitespace in one is transport noise from a
   * spreadsheet, and preserving it would make `"4.1"` and `"4.1 "` two different
   * requirements.
   */
  sourceTag: z.string().trim().min(1).max(200),
  /**
   * **Never trimmed.** `z.string().trim()` is a transform, not a check — it
   * rewrites the value — so using it here would have meant the importer could
   * not store the exact source wording that every claim downstream is a claim
   * about. This validates non-emptiness without touching the text.
   *
   * The first version of this schema did use `.trim()`, and the test asserting
   * that verbatim text survives intact used a string with internal newlines but
   * no leading or trailing space, so it passed while the defect was live.
   */
  verbatimText: z.string().refine((value) => value.trim().length > 0, {
    message: 'a requirement must have text',
  }),
  sourceModality: z.string().trim().min(1).max(40).nullable().default(null),
  page: LocatorPageSchema,
  section: z.string().trim().min(1).max(120).nullable().default(null),
  structuralKind: ImportStructuralKindSchema.default('CLAUSE'),
  offsetStart: LocatorOffsetSchema,
  offsetEnd: LocatorOffsetSchema,
  lineStart: LocatorLineSchema,
  lineEnd: LocatorLineSchema,
  /** The *source tag* of the parent, resolved to an id during import. */
  parentSourceTag: z.string().trim().min(1).max(200).nullable().default(null),
  additional: z.record(z.string(), z.string()).default({}),
});
export type RequirementImportRow = z.infer<typeof RequirementImportRowSchema>;

/**
 * The stable command envelope, deliberately separate from row validation.
 *
 * An import file is a batch: malformed rows are an expected, actionable
 * outcome and must reach the planner so it can return 1-based row numbers.
 * The caller still cannot omit or corrupt the provenance-bearing command
 * fields, but rows remain raw until `planRequirementImport` validates each one
 * independently.
 */
export const RequirementImportEnvelopeSchema = z.object({
  documentRevisionId: z.uuid(),
  /**
   * SHA-256 of the source file bytes, lowercase hex.
   *
   * Carries the idempotency of the import: the same file against the same
   * revision is the same import, and re-running it must not double the matrix.
   * Also the provenance anchor — "these rows came from that file" is only
   * checkable if the file is identified by content rather than by name. This
   * is a prepared internal command: the public ingestion boundary must parse
   * the file and compute this value from the same bytes, rather than trust a
   * caller to supply either independently ([D-0044]).
   */
  sourceFileSha256: z.string().regex(/^[0-9a-f]{64}$/),
  sourceFileName: z.string().trim().min(1).max(300),
  rows: z.array(z.unknown()).min(1),
});
export type RequirementImportEnvelope = z.infer<typeof RequirementImportEnvelopeSchema>;

/**
 * The fully validated shape of one import command.
 *
 * Use this at a boundary that needs a valid row object. The service uses the
 * envelope above instead, because it must preserve row-level diagnostics from
 * the planner rather than replace them with one generic command error.
 */
export const RequirementImportRequestSchema = RequirementImportEnvelopeSchema.extend({
  rows: z.array(RequirementImportRowSchema).min(1),
});
export type RequirementImportRequest = z.infer<typeof RequirementImportRequestSchema>;

/** Why a single row was refused. Reported per row, never as a total count. */
export const ImportRowProblemSchema = z.object({
  /** 1-based, matching what a person sees in their spreadsheet. */
  rowNumber: z.number().int().positive(),
  sourceTag: z.string().nullable(),
  problem: z.enum([
    'MISSING_SOURCE_TAG',
    'MISSING_VERBATIM_TEXT',
    'DUPLICATE_SOURCE_TAG',
    'PARENT_NOT_FOUND',
    'PARENT_CYCLE',
    'FIELD_TOO_LONG',
    'NON_REQUIREMENT_STRUCTURE',
  ]),
  detail: z.string(),
});
export type ImportRowProblem = z.infer<typeof ImportRowProblemSchema>;

/**
 * The outcome of an import.
 *
 * An import either takes every row or takes none. Partial acceptance would leave
 * a matrix that is silently missing requirements — and a missing requirement is
 * invisible in a way a malformed one is not, because nothing on screen is wrong.
 * The rejected rows are reported individually so the file can be fixed.
 */
export const RequirementImportResultSchema = z.object({
  accepted: z.boolean(),
  documentRevisionId: z.uuid(),
  sourceFileSha256: z.string().regex(/^[0-9a-f]{64}$/),
  importedCount: z.number().int().nonnegative(),
  /** True when this exact file was already imported against this revision. */
  alreadyImported: z.boolean(),
  problems: z.array(ImportRowProblemSchema),
});
export type RequirementImportResult = z.infer<typeof RequirementImportResultSchema>;

/**
 * Whether a requirement bears on this project at all.
 *
 * Kept as its own field rather than folded into the tailoring code, because they
 * answer different questions — "does this apply to us" and "how do we stand
 * against it" — and a vocabulary that merges them cannot express "applicable,
 * and we have not yet assessed it", which is the state most rows occupy for most
 * of a tailoring exercise.
 *
 * `UNDETERMINED` is the honest default and is deliberately not a silent one: an
 * unassessed row reads as unassessed.
 */
export const ApplicabilitySchema = z.enum(['APPLICABLE', 'NOT_APPLICABLE', 'UNDETERMINED']);
export type Applicability = z.infer<typeof ApplicabilitySchema>;

/** The independent M2.3 axis identities. */
export const RequirementStatusAxisSchema = z.enum(['IMPLEMENTATION', 'VERIFICATION', 'EVIDENCE']);
export type RequirementStatusAxis = z.infer<typeof RequirementStatusAxisSchema>;

/** §12 implementation status; NOT_ASSESSED is the legacy projection only. */
export const RequirementImplementationStatusSchema = z.enum([
  'NOT_ASSESSED',
  'NOT_PLANNED',
  'PLANNED',
  'IMPLEMENTED',
]);
export type RequirementImplementationStatus = z.infer<typeof RequirementImplementationStatusSchema>;

/** §12 verification status; verification is distinct from its method. */
export const RequirementVerificationStatusSchema = z.enum([
  'NOT_ASSESSED',
  'NOT_STARTED',
  'PENDING',
  'VERIFIED',
]);
export type RequirementVerificationStatus = z.infer<typeof RequirementVerificationStatusSchema>;

/** M2.3 evidence coverage status; artifact bundles/acceptance remain M2.4. */
export const RequirementEvidenceStatusSchema = z.enum(['NOT_ASSESSED', 'MISSING', 'AVAILABLE']);
export type RequirementEvidenceStatus = z.infer<typeof RequirementEvidenceStatusSchema>;

export const RequirementApplicabilitySourceSchema = z.enum([
  'EXPLICIT',
  'INHERITED',
  'LEGACY_DEFAULT',
]);
export type RequirementApplicabilitySource = z.infer<typeof RequirementApplicabilitySourceSchema>;

export const RequirementAxisSourceSchema = z.enum(['EXPLICIT', 'LEGACY_DEFAULT']);
export type RequirementAxisSource = z.infer<typeof RequirementAxisSourceSchema>;

const RequirementAxisAttributionSchema = z.object({
  axisVersionId: z.uuid().nullable(),
  source: RequirementAxisSourceSchema,
  recordedByPersonId: z.uuid().nullable(),
  recordedAt: z.iso.datetime().nullable(),
});

export const RequirementImplementationSnapshotSchema = RequirementAxisAttributionSchema.extend({
  status: RequirementImplementationStatusSchema,
}).strict();
export type RequirementImplementationSnapshot = z.infer<
  typeof RequirementImplementationSnapshotSchema
>;

export const RequirementVerificationSnapshotSchema = RequirementAxisAttributionSchema.extend({
  status: RequirementVerificationStatusSchema,
}).strict();
export type RequirementVerificationSnapshot = z.infer<typeof RequirementVerificationSnapshotSchema>;

export const RequirementEvidenceSnapshotSchema = RequirementAxisAttributionSchema.extend({
  status: RequirementEvidenceStatusSchema,
}).strict();
export type RequirementEvidenceSnapshot = z.infer<typeof RequirementEvidenceSnapshotSchema>;

export const RequirementApplicabilitySnapshotSchema = z
  .object({
    value: ApplicabilitySchema,
    source: RequirementApplicabilitySourceSchema,
    assessmentId: z.uuid().nullable(),
    inheritedFromRequirementId: z.uuid().nullable(),
    approverPersonId: z.uuid().nullable(),
  })
  .strict();
export type RequirementApplicabilitySnapshot = z.infer<
  typeof RequirementApplicabilitySnapshotSchema
>;

export const RequirementStatusProjectionSchema = z
  .object({
    applicability: RequirementApplicabilitySnapshotSchema,
    implementation: RequirementImplementationSnapshotSchema,
    verification: RequirementVerificationSnapshotSchema,
    evidence: RequirementEvidenceSnapshotSchema,
  })
  .strict();
export type RequirementStatusProjection = z.infer<typeof RequirementStatusProjectionSchema>;

const LEGACY_AXIS_ATTRIBUTION = {
  axisVersionId: null,
  source: 'LEGACY_DEFAULT' as const,
  recordedByPersonId: null,
  recordedAt: null,
};

/** Safe projection for pre-M2.3 rows; it carries no fabricated attribution. */
export const DEFAULT_REQUIREMENT_STATUS_PROJECTION: RequirementStatusProjection = {
  applicability: {
    value: 'UNDETERMINED',
    source: 'LEGACY_DEFAULT',
    assessmentId: null,
    inheritedFromRequirementId: null,
    approverPersonId: null,
  },
  implementation: { ...LEGACY_AXIS_ATTRIBUTION, status: 'NOT_ASSESSED' },
  verification: { ...LEGACY_AXIS_ATTRIBUTION, status: 'NOT_ASSESSED' },
  evidence: { ...LEGACY_AXIS_ATTRIBUTION, status: 'NOT_ASSESSED' },
};

export const RequirementStatusAxisInputSchema = z
  .object({
    projectId: z.uuid(),
    sourceRequirementId: z.uuid(),
    axis: RequirementStatusAxisSchema,
    status: z.string().trim().min(1).max(40),
    rationale: z.string().trim().min(1).max(12_000).nullable().default(null),
    supersedesAxisVersionId: z.uuid().nullable().default(null),
  })
  .strict()
  .superRefine((value, context) => {
    const valid =
      (value.axis === 'IMPLEMENTATION' &&
        RequirementImplementationStatusSchema.safeParse(value.status).success) ||
      (value.axis === 'VERIFICATION' &&
        RequirementVerificationStatusSchema.safeParse(value.status).success) ||
      (value.axis === 'EVIDENCE' &&
        RequirementEvidenceStatusSchema.safeParse(value.status).success);

    if (!valid) {
      context.addIssue({
        code: 'custom',
        path: ['status'],
        message: `status is not valid for the ${value.axis.toLowerCase()} axis`,
      });
    }
  });
export type RequirementStatusAxisInput = z.infer<typeof RequirementStatusAxisInputSchema>;

export const RequirementStatusAxisRecordSchema = z
  .object({
    id: z.uuid(),
    organizationId: z.uuid(),
    projectId: z.uuid(),
    sourceRequirementId: z.uuid(),
    axis: RequirementStatusAxisSchema,
    status: z.string().trim().min(1).max(40),
    rationale: z.string().trim().min(1).max(12_000).nullable(),
    recordedByPersonId: z.uuid(),
    recordedAt: z.iso.datetime(),
    supersedesAxisVersionId: z.uuid().nullable(),
    supersededAt: z.iso.datetime().nullable(),
  })
  .strict();
export type RequirementStatusAxisRecord = z.infer<typeof RequirementStatusAxisRecordSchema>;

export const RequirementStatusAxisHistoryQuerySchema = z.object({
  projectId: z.uuid(),
  sourceRequirementId: z.uuid(),
  axis: RequirementStatusAxisSchema,
});
export type RequirementStatusAxisHistoryQuery = z.infer<
  typeof RequirementStatusAxisHistoryQuerySchema
>;

/**
 * An immutable, assessment-bound reference to a frozen document revision.
 * The revision id is the evidence artifact identity; the human text is only
 * an annotation explaining why that artifact supports this particular
 * assessment.
 */
export const TailoringEvidenceInputSchema = z
  .object({
    artifactDocumentRevisionId: z.uuid(),
    summary: z.string().trim().min(1).max(8_000),
    sourceLabel: z.string().trim().min(1).max(300).nullable().default(null),
  })
  .strict();
export type TailoringEvidenceInput = z.infer<typeof TailoringEvidenceInputSchema>;

/**
 * One cell of the matrix: this project's position on this requirement.
 *
 * `code` is an opaque scheme-local ID at T2. The vocabulary remains data
 * ([D-0042]) — an enum here would make the tool single-customer on its first
 * commit — while the database proves a non-null code belongs to the stated
 * project scheme.
 *
 * Assessments **supersede**; they are not rewritten. The product's claim is that
 * a reader can reconstruct why a decision stands, and a decision edited in place
 * has no history to reconstruct. A row carrying `supersededAt` is history and is
 * frozen in the database.
 */
export const TailoringAssessmentSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  sourceRequirementId: z.uuid(),
  applicability: ApplicabilitySchema,
  /** The project scheme that defines `code`, when a code is assigned. */
  tailoringSchemeId: z.uuid().nullable().default(null),
  code: z.string().trim().min(1).max(60).nullable(),
  rationale: z.string().trim().min(1).nullable(),
  adjudicatedByPersonId: z.uuid(),
  adjudicatedAt: z.iso.datetime(),
  supersedesAssessmentId: z.uuid().nullable(),
  supersededAt: z.iso.datetime().nullable(),
  /**
   * For NOT_APPLICABLE only: the approved applicability request whose id is
   * also this assessment's primary key (server-assigned version binding).
   */
  applicabilityRequestId: z.uuid().nullable().default(null),
  /** Present only when an assistant proposal became this human decision. */
  assistantRunId: z.uuid().nullable().default(null),
  assistantProposalId: z.uuid().nullable().default(null),
});
export type TailoringAssessment = z.infer<typeof TailoringAssessmentSchema>;

/**
 * Ruling a requirement out is always an auditable claim and therefore needs a
 * reason. Code-specific rationale rules are deliberately not repeated here:
 * they are resolved from the selected immutable scheme and enforced by the
 * tenant-scoped database trigger, including for non-HTTP writers.
 */
export function assessmentRequiresRationale(applicability: Applicability): boolean {
  return applicability === 'NOT_APPLICABLE';
}

/**
 * Exact N/A payload string bound into `payloadDigest` and reproduced by the
 * database gate trigger. Fields are pipe-separated:
 * applicability | normalizedSchemeUuidOrNull | codeOrNull | trimmedRationale | supersedesAssessmentIdOrNull
 *
 * UUIDs are lowercased; absent values are the literal token `null`. Do not
 * change this format without updating the SQL trigger in lockstep.
 */
export function canonicalNotApplicablePayload(parts: {
  tailoringSchemeId: string | null;
  code: string | null;
  rationale: string;
  supersedesAssessmentId: string | null;
}): string {
  const scheme = parts.tailoringSchemeId === null ? 'null' : parts.tailoringSchemeId.toLowerCase();
  const code = parts.code === null ? 'null' : parts.code;
  const supersedes =
    parts.supersedesAssessmentId === null ? 'null' : parts.supersedesAssessmentId.toLowerCase();
  return `NOT_APPLICABLE|${scheme}|${code}|${parts.rationale.trim()}|${supersedes}`;
}

export const TailoringAssessmentInputSchema = z
  .object({
    projectId: z.uuid(),
    sourceRequirementId: z.uuid(),
    applicability: ApplicabilitySchema,
    tailoringSchemeId: z.uuid().nullable().default(null),
    code: z.string().trim().min(1).max(60).nullable().default(null),
    // A gap retains this exact human rationale as its durable condition. Keep
    // the write contract aligned with that bounded, readable consequence.
    rationale: z.string().trim().min(1).max(12_000).nullable().default(null),
    /** Evidence is written atomically after the new assessment has an id. */
    evidence: z.array(TailoringEvidenceInputSchema).max(50).default([]),
    /**
     * The assessment this one replaces, if any.
     *
     * Required when one exists, so a caller cannot create a second current row
     * by omitting it. The database enforces one current assessment per cell, and
     * this is how a legitimate supersession identifies which row it retires.
     */
    supersedesAssessmentId: z.uuid().nullable().default(null),
    /**
     * For NOT_APPLICABLE only: the server-assigned id of an approved
     * TailoringApplicabilityRequest. The assessment id will be set to this value.
     * The service verifies payload digest, independent approval, tenant/project/req match,
     * and that the requester is not the approver.
     */
    applicabilityRequestId: z.uuid().nullable().optional(),
  })
  .refine(
    (value) => !assessmentRequiresRationale(value.applicability) || value.rationale !== null,
    {
      message: 'a rationale is required when ruling a requirement out',
      path: ['rationale'],
    },
  )
  .refine((value) => value.code === null || value.tailoringSchemeId !== null, {
    message: 'a tailoring scheme is required when assigning a tailoring code',
    path: ['tailoringSchemeId'],
  })
  .refine(
    (value) =>
      value.applicability !== 'NOT_APPLICABLE' || (value.applicabilityRequestId ?? null) !== null,
    {
      message: 'an approved applicability request id is required for NOT_APPLICABLE',
      path: ['applicabilityRequestId'],
    },
  );
export type TailoringAssessmentInput = z.infer<typeof TailoringAssessmentInputSchema>;

/**
 * The explicit selection of one project's view of one requirement corpus.
 *
 * A project does not own one implicit requirement set: it can be assessed
 * against several frozen corpora over its life. Requiring both identifiers at
 * the boundary makes that choice auditable and prevents a matrix read from
 * silently selecting whichever set happened to be imported most recently.
 */
export const TailoringMatrixQuerySchema = z.object({
  projectId: z.uuid(),
  requirementSetId: z.uuid(),
});
export type TailoringMatrixQuery = z.infer<typeof TailoringMatrixQuerySchema>;

/**
 * A project context for choosing a frozen source corpus.
 *
 * The project intentionally does not imply a default corpus: this query merely
 * proves the project is visible to the caller before showing the tenant's
 * available sets for an explicit human choice.
 */
export const TailoringRequirementSetListQuerySchema = z.object({
  projectId: z.uuid(),
});
export type TailoringRequirementSetListQuery = z.infer<
  typeof TailoringRequirementSetListQuerySchema
>;

/** A frozen corpus a person may explicitly select for a project matrix. */
export const RequirementSetSummarySchema = z.object({
  id: z.uuid(),
  documentRevisionId: z.uuid(),
  sourceFileName: z.string().trim().min(1).max(300),
  requirementCount: z.number().int().nonnegative(),
  createdAt: z.iso.datetime(),
});
export type RequirementSetSummary = z.infer<typeof RequirementSetSummarySchema>;

/** The explicit cell whose supersession history is being requested. */
export const TailoringAssessmentHistoryQuerySchema = z.object({
  projectId: z.uuid(),
  sourceRequirementId: z.uuid(),
});
export type TailoringAssessmentHistoryQuery = z.infer<typeof TailoringAssessmentHistoryQuerySchema>;

/** Oldest-first history for one matrix cell; rows are never edited in place. */
export const TailoringAssessmentHistorySchema = z.array(TailoringAssessmentSchema);
export type TailoringAssessmentHistory = z.infer<typeof TailoringAssessmentHistorySchema>;

/**
 * A project-owned tailoring vocabulary. Code identities are opaque data rather
 * than an enum: two programs may legitimately use different names and
 * definitions for the same kind of disposition.
 */
export const TailoringCodeDefinitionSchema = z
  .object({
    /** Stable, scheme-local identifier the assistant is allowed to return. */
    id: z.string().trim().min(1).max(60),
    label: z.string().trim().min(1).max(160),
    definition: z.string().trim().min(1).max(8_000),
    /** A code-level rule enforced against the selected scheme in the database. */
    requiresRationale: z.boolean().default(true),
    /** A final assessment under this code must carry an artifact-bound evidence link. */
    requiresEvidence: z.boolean().default(false),
    /** A human assessment under this code creates a durable Gap. */
    countsAsGap: z.boolean().default(false),
    /** Closing the resulting gap requires a durable external acceptance reference. */
    requiresExternalAcceptance: z.boolean().default(false),
    /** The code settles tailoring classification, not its later supersession history. */
    isTerminal: z.boolean().default(false),
  })
  .strict();
export type TailoringCodeDefinition = z.infer<typeof TailoringCodeDefinitionSchema>;

export const TailoringSchemeSchema = z
  .object({
    id: z.uuid(),
    projectId: z.uuid(),
    name: z.string().trim().min(1).max(160),
    description: z.string().trim().min(1).max(2_000).nullable(),
    codes: z.array(TailoringCodeDefinitionSchema),
  })
  .strict();
export type TailoringScheme = z.infer<typeof TailoringSchemeSchema>;

/** A scheme as it appears in the administration surface. */
export const TailoringSchemeAdministrationSchema = TailoringSchemeSchema.extend({
  isActive: z.boolean(),
  createdAt: z.iso.datetime(),
}).strict();
export type TailoringSchemeAdministration = z.infer<typeof TailoringSchemeAdministrationSchema>;

/** Schemes and code definitions are created together and never edited in place. */
export const TailoringSchemeCreateRequestSchema = z
  .object({
    projectId: z.uuid(),
    name: z.string().trim().min(1).max(160),
    description: z.string().trim().min(1).max(2_000).nullable().default(null),
    codes: z.array(TailoringCodeDefinitionSchema).min(1).max(100),
    activate: z.boolean().default(true),
  })
  .strict()
  .superRefine((value, context) => {
    const seen = new Set<string>();

    for (const [index, code] of value.codes.entries()) {
      if (seen.has(code.id)) {
        context.addIssue({
          code: 'custom',
          path: ['codes', index, 'id'],
          message: 'tailoring code ids must be unique within a scheme',
        });
      }
      seen.add(code.id);

      if (code.countsAsGap && !code.requiresRationale) {
        context.addIssue({
          code: 'custom',
          path: ['codes', index, 'requiresRationale'],
          message: 'a code that counts as a gap must require a rationale',
        });
      }

      if (code.requiresExternalAcceptance && !code.countsAsGap) {
        context.addIssue({
          code: 'custom',
          path: ['codes', index, 'countsAsGap'],
          message: 'external acceptance is meaningful only for a gap code',
        });
      }
    }
  });
export type TailoringSchemeCreateRequest = z.infer<typeof TailoringSchemeCreateRequestSchema>;

export const TailoringSchemePathSchema = z.object({
  projectId: z.uuid(),
  tailoringSchemeId: z.uuid(),
});
export type TailoringSchemePath = z.infer<typeof TailoringSchemePathSchema>;

export const TailoringAssessmentPathSchema = z.object({
  tailoringAssessmentId: z.uuid(),
});
export type TailoringAssessmentPath = z.infer<typeof TailoringAssessmentPathSchema>;

/**
 * Request to record a NOT_APPLICABLE assessment.
 * The server assigns the assessment version id (the request id).
 * The exact proposed payload is bound by the canonical digest.
 */
export const TailoringApplicabilityRequestInputSchema = z
  .object({
    projectId: z.uuid(),
    sourceRequirementId: z.uuid(),
    // Must be NOT_APPLICABLE for this path; other values are rejected.
    applicability: z.literal('NOT_APPLICABLE'),
    tailoringSchemeId: z.uuid().nullable().default(null),
    code: z.string().trim().min(1).max(60).nullable().default(null),
    rationale: z.string().trim().min(1).max(12_000),
    /**
     * Optimistic concurrency token for the cell's current assessment.
     * Null only when the cell has no current assessment; otherwise must name
     * exactly the current row. Bound into the payload digest so approval cannot
     * be replayed after a supersession.
     */
    supersedesAssessmentId: z.uuid().nullable().default(null),
  })
  .strict()
  .refine((value) => value.code === null || value.tailoringSchemeId !== null, {
    message: 'a tailoring scheme is required when assigning a tailoring code',
    path: ['tailoringSchemeId'],
  });
export type TailoringApplicabilityRequestInput = z.infer<
  typeof TailoringApplicabilityRequestInputSchema
>;

export const TailoringApplicabilityRequestSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  sourceRequirementId: z.uuid(),
  proposedApplicability: z.literal('NOT_APPLICABLE'),
  proposedTailoringSchemeId: z.uuid().nullable(),
  proposedCode: z.string().trim().min(1).max(60).nullable(),
  proposedRationale: z.string().trim().min(1).max(12_000),
  supersedesAssessmentId: z.uuid().nullable(),
  payloadDigest: z.string().regex(/^[0-9a-f]{64}$/),
  requesterPersonId: z.uuid(),
  requesterSessionId: z.uuid().nullable(),
  requestedAt: z.iso.datetime(),
});
export type TailoringApplicabilityRequest = z.infer<typeof TailoringApplicabilityRequestSchema>;

export const TailoringApplicabilityRequestPathSchema = z.object({
  requestId: z.uuid(),
});
export type TailoringApplicabilityRequestPath = z.infer<
  typeof TailoringApplicabilityRequestPathSchema
>;

export const TailoringApplicabilityApprovalInputSchema = z.object({}).strict();
export type TailoringApplicabilityApprovalInput = z.infer<
  typeof TailoringApplicabilityApprovalInputSchema
>;

export const TailoringApplicabilityApprovalSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  requestId: z.uuid(),
  approverPersonId: z.uuid(),
  approverSessionId: z.uuid().nullable(),
  approvedAt: z.iso.datetime(),
});
export type TailoringApplicabilityApproval = z.infer<typeof TailoringApplicabilityApprovalSchema>;

export const GapPathSchema = z.object({
  gapId: z.uuid(),
});
export type GapPath = z.infer<typeof GapPathSchema>;

/** A citable project-scope fact, optionally specific to one requirement. */
export const ProjectScopeClaimSchema = z
  .object({
    id: z.uuid(),
    projectId: z.uuid(),
    sourceRequirementId: z.uuid().nullable(),
    statement: z.string().trim().min(1).max(8_000),
    sourceLabel: z.string().trim().min(1).max(300).nullable(),
  })
  .strict();
export type ProjectScopeClaim = z.infer<typeof ProjectScopeClaimSchema>;

export const ProjectScopeClaimCreateRequestSchema = ProjectScopeClaimSchema.pick({
  projectId: true,
  sourceRequirementId: true,
  statement: true,
  sourceLabel: true,
});
export type ProjectScopeClaimCreateRequest = z.infer<typeof ProjectScopeClaimCreateRequestSchema>;

/** A safe summary of linked evidence. URLs are intentionally not a field. */
export const TailoringEvidenceSummarySchema = z
  .object({
    id: z.uuid(),
    projectId: z.uuid(),
    sourceRequirementId: z.uuid(),
    /** Null is tolerated only while reading a pre-T3 immutable run snapshot. */
    tailoringAssessmentId: z.uuid().nullable().default(null),
    /** Null is tolerated only while reading a pre-T3 immutable run snapshot. */
    artifactDocumentRevisionId: z.uuid().nullable().default(null),
    summary: z.string().trim().min(1).max(8_000),
    sourceLabel: z.string().trim().min(1).max(300).nullable(),
  })
  .strict();
export type TailoringEvidenceSummary = z.infer<typeof TailoringEvidenceSummarySchema>;

export const TailoringEvidenceCreateRequestSchema = TailoringEvidenceInputSchema;
export type TailoringEvidenceCreateRequest = z.infer<typeof TailoringEvidenceCreateRequestSchema>;

/** A frozen document revision that may be selected as evidence. */
export const TailoringEvidenceArtifactSchema = z
  .object({
    id: z.uuid(),
    documentNumber: z.string().trim().min(1).max(120),
    documentTitle: z.string().trim().min(1).max(300),
    revisionLabel: z.string().trim().min(1).max(60),
    contentHashAlgorithm: z.string().trim().min(1).max(20),
    contentHashDigest: z.string().regex(/^[0-9a-f]{64}$/),
  })
  .strict();
export type TailoringEvidenceArtifact = z.infer<typeof TailoringEvidenceArtifactSchema>;

export const GapStateSchema = z.enum(['OPEN', 'CLOSED', 'SUPERSEDED']);
export type GapState = z.infer<typeof GapStateSchema>;

/**
 * Do not infer this from WorkItem.type. The relation says why the existing
 * work item participates in this gap; T3 intentionally has one explicit
 * link type and may extend it only with a future decision.
 */
export const GapWorkItemLinkTypeSchema = z.enum(['CLOSURE_ACTION']);
export type GapWorkItemLinkType = z.infer<typeof GapWorkItemLinkTypeSchema>;

export const GapWorkItemSchema = z
  .object({
    id: z.uuid(),
    gapId: z.uuid(),
    workItemId: z.uuid(),
    linkType: GapWorkItemLinkTypeSchema,
    createdAt: z.iso.datetime(),
  })
  .strict();
export type GapWorkItem = z.infer<typeof GapWorkItemSchema>;

/** A durable gap caused by one human-authoritative assessment. */
export const GapSchema = z
  .object({
    id: z.uuid(),
    organizationId: z.uuid(),
    projectId: z.uuid(),
    sourceRequirementId: z.uuid(),
    tailoringAssessmentId: z.uuid(),
    condition: z.string().trim().min(1).max(12_000),
    requiresExternalAcceptance: z.boolean(),
    state: GapStateSchema,
    supersedesGapId: z.uuid().nullable(),
    supersededAt: z.iso.datetime().nullable(),
    closedAt: z.iso.datetime().nullable(),
    closedByPersonId: z.uuid().nullable(),
    closureRationale: z.string().trim().min(1).max(12_000).nullable(),
    externalAcceptanceReference: z.string().trim().min(1).max(500).nullable(),
    externalAcceptedAt: z.iso.datetime().nullable(),
    createdAt: z.iso.datetime(),
    closureActions: z.array(GapWorkItemSchema).default([]),
  })
  .strict();
export type Gap = z.infer<typeof GapSchema>;

export const GapWorkItemCreateRequestSchema = z
  .object({
    projectId: z.uuid(),
    workItemId: z.uuid(),
    linkType: GapWorkItemLinkTypeSchema.default('CLOSURE_ACTION'),
  })
  .strict();
export type GapWorkItemCreateRequest = z.infer<typeof GapWorkItemCreateRequestSchema>;

export const GapCloseRequestSchema = z
  .object({
    closureRationale: z.string().trim().min(1).max(12_000),
    externalAcceptanceReference: z.string().trim().min(1).max(500).nullable().default(null),
    externalAcceptedAt: z.iso.datetime().nullable().default(null),
  })
  .strict();
export type GapCloseRequest = z.infer<typeof GapCloseRequestSchema>;

/** The complete, server-built input sent to the assistant provider. */
export const TailoringAssistantInputSchema = z
  .object({
    organizationId: z.uuid(),
    programId: z.uuid(),
    projectId: z.uuid(),
    requirementSetId: z.uuid(),
    sourceRequirementId: z.uuid(),
    requirement: SourceRequirementSchema,
    currentAssessment: TailoringAssessmentSchema.nullable(),
    tailoringScheme: TailoringSchemeSchema,
    scopeClaims: z.array(ProjectScopeClaimSchema),
    evidenceSummaries: z.array(TailoringEvidenceSummarySchema),
    humanQuestion: z.string().trim().min(1).max(8_000).nullable(),
    additionalContext: z.string().trim().min(1).max(8_000).nullable(),
  })
  .strict()
  .refine((value) => value.requirement.id === value.sourceRequirementId, {
    message: 'assistant input requirement identity must match its source requirement id',
    path: ['requirement'],
  });
export type TailoringAssistantInput = z.infer<typeof TailoringAssistantInputSchema>;

/**
 * Structured output from the model. It remains a proposal until a human records
 * an explicit disposition; confidence is informational and has no authority.
 */
export const TailoringAssistantProposalSchema = z
  .object({
    proposedApplicability: ApplicabilitySchema,
    proposedTailoringCodeId: z.string().trim().min(1).max(60).nullable(),
    proposedRationale: z.string().trim().min(1).max(12_000).nullable(),
    identifiedEvidenceNeeds: z.array(z.string().trim().min(1).max(2_000)).max(50),
    possibleGap: z.string().trim().min(1).max(8_000).nullable(),
    proposedClosureAction: z.string().trim().min(1).max(8_000).nullable(),
    /** Each entry must be an exact excerpt from the immutable requirement. */
    citedSupportingSourceText: z.array(z.string().min(1).max(12_000)).min(1).max(20),
    assumptions: z.array(z.string().trim().min(1).max(2_000)).max(50),
    uncertainty: z.string().trim().min(1).max(4_000).nullable(),
    // Stored as DECIMAL(4,3); reject excess precision rather than letting the
    // database round an immutable model output after validation.
    confidence: z.number().min(0).max(1).multipleOf(0.001).nullable().default(null),
  })
  .strict()
  .refine(
    (value) =>
      !assessmentRequiresRationale(value.proposedApplicability) || value.proposedRationale !== null,
    {
      message: 'a proposed rationale is required when ruling a requirement out',
      path: ['proposedRationale'],
    },
  );
export type TailoringAssistantProposal = z.infer<typeof TailoringAssistantProposalSchema>;

export const AssistantRunFailureCodeSchema = z.enum([
  'MODEL_UNAVAILABLE',
  'MODEL_TIMEOUT',
  'MALFORMED_OUTPUT',
  'UNSUPPORTED_CODE',
]);
export type AssistantRunFailureCode = z.infer<typeof AssistantRunFailureCodeSchema>;

export const AssistantRunFailureSchema = z
  .object({
    code: AssistantRunFailureCodeSchema,
    message: z.string().trim().min(1).max(500),
    occurredAt: z.iso.datetime(),
  })
  .strict();
export type AssistantRunFailure = z.infer<typeof AssistantRunFailureSchema>;

export const AssistantDispositionActionSchema = z.enum(['ACCEPT', 'EDIT_AND_ACCEPT', 'REJECT']);
export type AssistantDispositionAction = z.infer<typeof AssistantDispositionActionSchema>;

export const AssistantDispositionSchema = z
  .object({
    id: z.uuid(),
    assistantRunId: z.uuid(),
    assistantProposalId: z.uuid(),
    action: AssistantDispositionActionSchema,
    actorPersonId: z.uuid(),
    actorSessionId: z.uuid().nullable(),
    assessmentId: z.uuid().nullable(),
    rejectionReason: z.string().trim().min(1).max(2_000).nullable(),
    occurredAt: z.iso.datetime(),
  })
  .strict();
export type AssistantDisposition = z.infer<typeof AssistantDispositionSchema>;

export const AssistantRunStatusSchema = z.enum(['PENDING', 'PROPOSED', 'FAILED']);
export type AssistantRunStatus = z.infer<typeof AssistantRunStatusSchema>;

/**
 * Object fields common to the full persisted run and the redacted matrix-row
 * summary. Keep this unrefined so the summary can safely omit private input
 * fields in Zod 4 before the shared terminal-state validation is applied.
 */
const AssistantRunBaseSchema = z
  .object({
    id: z.uuid(),
    organizationId: z.uuid(),
    programId: z.uuid(),
    projectId: z.uuid(),
    requirementSetId: z.uuid(),
    sourceRequirementId: z.uuid(),
    tailoringSchemeId: z.uuid(),
    retryOfAssistantRunId: z.uuid().nullable(),
    actorPersonId: z.uuid(),
    actorSessionId: z.uuid().nullable(),
    model: z.string().trim().min(1).max(120),
    reasoningLevel: z.literal('high'),
    promptTemplateVersion: z.string().trim().min(1).max(120),
    inputSnapshot: TailoringAssistantInputSchema,
    inputSha256: z.string().regex(/^[0-9a-f]{64}$/),
    requestedAt: z.iso.datetime(),
    status: AssistantRunStatusSchema,
    proposal: TailoringAssistantProposalSchema.nullable(),
    failure: AssistantRunFailureSchema.nullable(),
    disposition: AssistantDispositionSchema.nullable(),
  })
  .strict();

type AssistantRunTerminalState = Pick<
  z.infer<typeof AssistantRunBaseSchema>,
  'status' | 'proposal' | 'failure' | 'disposition'
>;

function validateAssistantRunTerminalState(
  value: AssistantRunTerminalState,
  context: z.RefinementCtx,
): void {
  const terminalCount = Number(value.proposal !== null) + Number(value.failure !== null);

  if (value.status === 'PENDING' && terminalCount !== 0) {
    context.addIssue({ code: 'custom', message: 'a pending run has no terminal result' });
  }

  if (value.status === 'PROPOSED' && (value.proposal === null || value.failure !== null)) {
    context.addIssue({ code: 'custom', message: 'a proposed run has exactly one proposal' });
  }

  if (value.status === 'FAILED' && (value.failure === null || value.proposal !== null)) {
    context.addIssue({ code: 'custom', message: 'a failed run has exactly one failure' });
  }

  if (value.disposition !== null && value.proposal === null) {
    context.addIssue({
      code: 'custom',
      message: 'only a proposal can receive a human disposition',
    });
  }
}

/** The complete immutable run record, including its terminal proposal or failure. */
export const AssistantRunSchema = AssistantRunBaseSchema.superRefine(
  validateAssistantRunTerminalState,
);
export type AssistantRun = z.infer<typeof AssistantRunSchema>;

/** A smaller view embedded beside a matrix row; the full run exposes its input snapshot. */
export const AssistantRunSummarySchema = AssistantRunBaseSchema.omit({
  inputSnapshot: true,
  inputSha256: true,
}).superRefine(validateAssistantRunTerminalState);
export type AssistantRunSummary = z.infer<typeof AssistantRunSummarySchema>;

/** Public request: all model context is loaded server-side from these ids. */
export const TailoringAssistantRequestSchema = z
  .object({
    projectId: z.uuid(),
    requirementSetId: z.uuid(),
    sourceRequirementId: z.uuid(),
    humanQuestion: z.string().trim().min(1).max(8_000).nullable().default(null),
    additionalContext: z.string().trim().min(1).max(8_000).nullable().default(null),
    retryOfAssistantRunId: z.uuid().nullable().default(null),
  })
  .strict();
export type TailoringAssistantRequest = z.infer<typeof TailoringAssistantRequestSchema>;

const AssistantEditedAssessmentSchema = z
  .object({
    applicability: ApplicabilitySchema,
    code: z.string().trim().min(1).max(60).nullable().default(null),
    rationale: z.string().trim().min(1).max(12_000).nullable().default(null),
  })
  .refine(
    (value) => !assessmentRequiresRationale(value.applicability) || value.rationale !== null,
    {
      message: 'a rationale is required when ruling a requirement out',
      path: ['rationale'],
    },
  );

export const AssistantDispositionRequestSchema = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('ACCEPT'),
      evidence: z.array(TailoringEvidenceInputSchema).max(50).default([]),
      /**
       * Required when the accepted proposal (or edit) yields NOT_APPLICABLE.
       * Must be the exact approved request id for this cell; never inferred.
       */
      applicabilityRequestId: z.uuid().nullable().optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal('EDIT_AND_ACCEPT'),
      assessment: AssistantEditedAssessmentSchema,
      evidence: z.array(TailoringEvidenceInputSchema).max(50).default([]),
      /**
       * Required when the edited assessment is NOT_APPLICABLE.
       * Must be the exact approved request id for this cell; never inferred.
       */
      applicabilityRequestId: z.uuid().nullable().optional(),
    })
    .strict()
    .superRefine((value, context) => {
      if (
        value.assessment.applicability === 'NOT_APPLICABLE' &&
        (value.applicabilityRequestId ?? null) === null
      ) {
        context.addIssue({
          code: 'custom',
          path: ['applicabilityRequestId'],
          message: 'an approved applicability request id is required for NOT_APPLICABLE',
        });
      }
    }),
  z
    .object({
      action: z.literal('REJECT'),
      rejectionReason: z.string().trim().min(1).max(2_000).nullable().default(null),
    })
    .strict(),
]);
export type AssistantDispositionRequest = z.infer<typeof AssistantDispositionRequestSchema>;

/** A matrix row as the workbench presents it: the requirement and where it stands. */
export const MatrixRowSchema = z.object({
  requirement: SourceRequirementSchema,
  assessment: TailoringAssessmentSchema.nullable(),
  /** Additive M2.3 projection; legacy callers may omit it safely. */
  requirementStatus: RequirementStatusProjectionSchema.default(
    DEFAULT_REQUIREMENT_STATUS_PROJECTION,
  ),
  /** The immutable semantics of the code used by the current assessment. */
  assessmentCode: TailoringCodeDefinitionSchema.nullable().default(null),
  /** The current assessment's artifact-bound evidence, not legacy free text. */
  evidenceLinks: z.array(TailoringEvidenceSummarySchema).default([]),
  /** A gap is shown only for the current assessment; history remains separately durable. */
  gap: GapSchema.nullable().default(null),
  /** The project’s current vocabulary for a new or manually revised assessment. */
  activeTailoringScheme: TailoringSchemeSchema.nullable().default(null),
  /** The newest request for this cell, which may be a proposal or a visible failure. */
  assistantRun: AssistantRunSummarySchema.nullable().default(null),
  /** Depth in the decomposition tree, derived on read for display. */
  depth: z.number().int().nonnegative(),
});
export type MatrixRow = z.infer<typeof MatrixRowSchema>;
