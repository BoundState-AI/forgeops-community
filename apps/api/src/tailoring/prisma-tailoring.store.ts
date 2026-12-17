// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import {
  CONTENT_FROZEN_STATES,
  canonicalNotApplicablePayload,
  GapSchema,
  GapWorkItemSchema,
  MAX_ADJUDICATION_CONTEXT_ITEMS,
  MatrixRevisionSchema,
  MatrixRevisionSnapshotSchema,
  MatrixRevisionArtifactSchema,
  MatrixRowSchema,
  DEFAULT_REQUIREMENT_STATUS_PROJECTION,
  NarrativeDocumentArtifactSchema,
  NarrativeDocumentContentSchema,
  NarrativeDocumentDraftSchema,
  defaultNarrativeDocumentContent,
  ProjectScopeClaimSchema,
  RequirementLocatorSchema,
  RequirementStatusAxisRecordSchema,
  RequirementStatusProjectionSchema,
  RequirementSetSummarySchema,
  TailoringCodeDefinitionSchema,
  type AssistantRunSummary,
  type Applicability,
  TailoringEvidenceArtifactSchema,
  TailoringEvidenceSummarySchema,
  TailoringSchemeAdministrationSchema,
  type RequirementImportResult,
  type Gap,
  type GapWorkItem,
  type MatrixRevision,
  type MatrixRevisionArtifact,
  type MatrixRevisionArtifactFormat,
  type MatrixRevisionListQuery,
  type MatrixRevisionSnapshot,
  type NarrativeDocumentArtifact,
  type NarrativeDocumentContent,
  type NarrativeDocumentDraft,
  type NarrativeDocumentKind,
  TailoringAssessmentSchema,
  type MatrixRow,
  type ProjectScopeClaim,
  type RequirementSetSummary,
  type RequirementStatusAxisHistoryQuery,
  type RequirementStatusAxisRecord,
  type RequirementApplicabilitySnapshot,
  type SourceRequirement,
  type TailoringAssessment,
  type TailoringCodeDefinition,
  type TailoringEvidenceArtifact,
  type TailoringEvidenceSummary,
  type TailoringMatrixQuery,
  type TailoringScheme,
  type TailoringSchemeAdministration,
} from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import { AuditService } from '../audit/audit.service';
import { type Prisma, PrismaService } from '../infrastructure/database/prisma.service';
import { PrismaTailoringAssistantStore } from './prisma-tailoring-assistant.store';
import type {
  ActivateTailoringSchemeResult,
  CloseGapResult,
  ExistingRequirementSet,
  FreezeMatrixRevisionResult,
  GapCloseWrite,
  GapWorkItemWrite,
  LinkGapWorkItemResult,
  ProjectScopeClaimWrite,
  RecordTailoringAssessmentResult,
  RecordTailoringEvidenceResult,
  RequirementSetWrite,
  TailoringAssessmentWrite,
  TailoringEvidenceWrite,
  MatrixRevisionFreezeWrite,
  TailoringSchemeActivationWrite,
  TailoringSchemeWrite,
  RequirementStatusAxisWrite,
  RecordRequirementStatusAxisResult,
  TailoringStore,
  MatrixRevisionArtifactDownload,
  CreateNarrativeDocumentDraftResult,
  NarrativeDocumentArtifactDownload,
  NarrativeDocumentCreateWrite,
  NarrativeDocumentUpdateWrite,
  UpdateNarrativeDocumentDraftResult,
} from './tailoring.store';

import type {
  TailoringApplicabilityRequest,
  TailoringApplicabilityApproval,
  TailoringApplicabilityRequestInput,
} from '@forgeops/shared';
import {
  MATRIX_REVISION_ARTIFACT_RENDERER_VERSION,
  NARRATIVE_DOCUMENT_ARTIFACT_RENDERER_VERSION,
  renderClosureReportDocx,
  renderClosureRoadmapDocx,
  renderImplementationGuideDocx,
  renderMatrixRevisionCsv,
  renderMatrixRevisionXlsx,
  sha256Hex,
} from './matrix-revision-artifacts';

/** Bounds both the snapshot rows and artifact metadata loaded by the history endpoint. */
const MAX_MATRIX_REVISION_HISTORY = 100;

// A governed structured import may contain the supported 5,000-row batch.
// Keep its atomic write and audit event in one transaction, but give that
// bounded bulk operation enough time to complete under CI coverage overhead.
const REQUIREMENT_IMPORT_TRANSACTION_TIMEOUT_MS = 30_000;

/**
 * Prisma reports a unique-key collision as P2002. Narrowed here rather than
 * caught broadly, so an unrelated failure is never mistaken for a duplicate
 * import and reported as success.
 */
function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  );
}

/**
 * A state called ARCHIVED is not necessarily immutable evidence: an
 * abandoned DRAFT may move straight to ARCHIVED without ever being released.
 * `releasedAt` is the database-owned provenance that establishes the durable
 * content freeze, so it is the source of truth for evidence eligibility.
 */
const EVIDENCE_ARTIFACT_ELIGIBILITY: Prisma.DocumentRevisionWhereInput = {
  OR: [
    { state: { in: ['RELEASED', 'OBSOLETE'] } },
    { state: 'ARCHIVED', releasedAt: { not: null } },
  ],
};

function isEvidenceArtifactEligibilityViolation(error: unknown): boolean {
  return (
    error instanceof Error &&
    error.message.includes(
      'Tailoring evidence must cite a frozen document revision with release provenance',
    )
  );
}

function isCancelledClosureActionLinkViolation(error: unknown): boolean {
  return (
    error instanceof Error &&
    error.message.includes('A cancelled work item cannot be linked as a closure action')
  );
}

interface StoredRequirementRow {
  id: string;
  organizationId: string;
  requirementSetId: string;
  documentRevisionId: string;
  sourceTag: string;
  verbatimText: string;
  sourceModality: string | null;
  locatorPage: number | null;
  locatorSection: string | null;
  structuralKind: string;
  offsetStart: number | null;
  offsetEnd: number | null;
  lineStart: number | null;
  lineEnd: number | null;
  locatorAdditional: unknown;
  parentId: string | null;
  ordinal: number;
  provenance: string;
  createdAt: Date;
}

interface StoredTailoringAssessmentRow {
  id: string;
  organizationId: string;
  projectId: string;
  sourceRequirementId: string;
  applicability: Applicability;
  tailoringSchemeId: string | null;
  code: string | null;
  rationale: string | null;
  adjudicatedByPersonId: string;
  adjudicatedAt: Date;
  supersedesAssessmentId: string | null;
  supersededAt: Date | null;
  applicabilityRequestId: string | null;
  assistantRunId: string | null;
  assistantProposalId: string | null;
}

interface StoredRequirementStatusAxisRow {
  id: string;
  organizationId: string;
  projectId: string;
  sourceRequirementId: string;
  axis: string;
  status: string;
  rationale: string | null;
  recordedByPersonId: string;
  recordedAt: Date;
  supersedesAxisVersionId: string | null;
  supersededAt: Date | null;
}

interface StoredMatrixRevisionRow {
  id: string;
  organizationId: string;
  projectId: string;
  requirementSetId: string;
  sourceDocumentRevisionId: string;
  snapshotFormatVersion: string;
  snapshot: unknown;
  snapshotSha256: string;
  capturedByPersonId: string;
  capturedAt: Date;
}

interface StoredMatrixRevisionArtifactRow {
  id: string;
  matrixRevisionId: string;
  format: string;
  content: Uint8Array;
  contentSha256: string;
  rendererVersion: string;
  createdAt: Date;
}

interface StoredNarrativeDocumentDraftRow {
  id: string;
  organizationId: string;
  matrixRevisionId: string;
  kind: string;
  version: number;
  content: unknown;
  createdByPersonId: string;
  createdAt: Date;
  updatedByPersonId: string;
  updatedAt: Date;
}

interface StoredNarrativeDocumentArtifactRow {
  id: string;
  narrativeDocumentDraftId: string;
  version: number;
  format: string;
  content: Uint8Array;
  contentSha256: string;
  rendererVersion: string;
  createdAt: Date;
}

/** The database materializer is the sole authority for both snapshot and digest. */
interface MatrixRevisionMaterializationRow {
  sourceDocumentRevisionId: string;
  snapshot: unknown;
  snapshotSha256: string;
  capturedAt: Date;
}

interface StoredRequirementSetRow {
  id: string;
  documentRevisionId: string;
  sourceFileName: string;
  requirementCount: number;
  createdAt: Date;
}

interface StoredTailoringCodeRow {
  id: string;
  organizationId: string;
  tailoringSchemeId: string;
  codeId: string;
  label: string;
  definition: string;
  requiresRationale: boolean;
  requiresEvidence: boolean;
  countsAsGap: boolean;
  requiresExternalAcceptance: boolean;
  isTerminal: boolean;
}

interface StoredTailoringSchemeRow {
  id: string;
  projectId: string;
  name: string;
  description: string | null;
  isActive: boolean;
  createdAt: Date;
}

interface StoredEvidenceRow {
  id: string;
  projectId: string;
  sourceRequirementId: string;
  tailoringAssessmentId: string | null;
  artifactDocumentRevisionId: string | null;
  summary: string;
  sourceLabel: string | null;
}

interface StoredGapRow {
  id: string;
  organizationId: string;
  projectId: string;
  sourceRequirementId: string;
  tailoringAssessmentId: string;
  condition: string;
  requiresExternalAcceptance: boolean;
  state: string;
  supersedesGapId: string | null;
  supersededAt: Date | null;
  closedAt: Date | null;
  closedByPersonId: string | null;
  closureRationale: string | null;
  externalAcceptanceReference: string | null;
  externalAcceptedAt: Date | null;
  createdAt: Date;
}

interface StoredGapWorkItemRow {
  id: string;
  gapId: string;
  workItemId: string;
  linkType: string;
  createdAt: Date;
}

interface StoredEvidenceArtifactRow {
  id: string;
  revisionLabel: string;
  contentHashAlgorithm: string;
  contentHashDigest: string;
  document: { documentNumber: string; title: string };
}

/** The shape sent to Prisma after ids and parent references are resolved. */
interface RequirementInsertRow {
  id: string;
  organizationId: string;
  requirementSetId: string;
  documentRevisionId: string;
  sourceTag: string;
  verbatimText: string;
  sourceModality: string | null;
  locatorPage: number | null;
  locatorSection: string | null;
  structuralKind: 'CLAUSE' | 'LIST_ITEM' | 'TABLE_ROW';
  offsetStart: number | null;
  offsetEnd: number | null;
  lineStart: number | null;
  lineEnd: number | null;
  locatorAdditional: Record<string, string>;
  parentId: string | null;
  ordinal: number;
  provenance: 'STRUCTURED_IMPORT';
}

/** @internal Pure import invariant helper, unit-tested beside this store. */
export function requiredId(idsByOrdinal: ReadonlyMap<number, string>, ordinal: number): string {
  const id = idsByOrdinal.get(ordinal);

  if (!id) {
    throw new Error(`Requirement import references missing ordinal ${String(ordinal)}.`);
  }

  return id;
}

/**
 * Prisma chunks a large `createMany` call to stay below PostgreSQL's bind
 * parameter limit. The parent foreign key is immediate, so rows must be sent
 * parent-first even though their persisted `ordinal` remains the file order.
 */
/** @internal Produces the physical parent-first order for a validated import. */
export function parentFirst(
  requirements: readonly RequirementSetWrite['requirements'][number][],
): readonly RequirementSetWrite['requirements'][number][] {
  const byOrdinal = new Map<number, RequirementSetWrite['requirements'][number]>();
  const childrenByParent = new Map<number, RequirementSetWrite['requirements'][number][]>();
  const roots: RequirementSetWrite['requirements'][number][] = [];

  for (const item of requirements) {
    if (byOrdinal.has(item.ordinal)) {
      throw new Error(`Requirement import repeats ordinal ${String(item.ordinal)}.`);
    }

    byOrdinal.set(item.ordinal, item);
  }

  for (const item of requirements) {
    if (item.parentOrdinal === null) {
      roots.push(item);
      continue;
    }

    if (!byOrdinal.has(item.parentOrdinal)) {
      throw new Error(
        `Requirement import references missing parent ordinal ${String(item.parentOrdinal)}.`,
      );
    }

    const children = childrenByParent.get(item.parentOrdinal) ?? [];
    children.push(item);
    childrenByParent.set(item.parentOrdinal, children);
  }

  const ordered: RequirementSetWrite['requirements'][number][] = [];
  // Array iterators observe appended entries, making this a breadth-first
  // parent-before-child walk without an indexed lookup or recursive call.
  for (const item of roots) {
    ordered.push(item);
    roots.push(...(childrenByParent.get(item.ordinal) ?? []));
  }

  if (ordered.length !== requirements.length) {
    throw new Error('Requirement import contains a parent cycle.');
  }

  return ordered;
}

function toSourceRequirement(row: StoredRequirementRow): SourceRequirement {
  return {
    id: row.id,
    organizationId: row.organizationId,
    documentRevisionId: row.documentRevisionId,
    sourceTag: row.sourceTag,
    verbatimText: row.verbatimText,
    sourceModality: row.sourceModality,
    // Parsed, not cast. The column is jsonb and nothing at the database level
    // constrains it to a flat string map, so a nested object or a number would
    // otherwise be handed to the UI wearing a type it does not have. A stored
    // value that cannot be read is a fault to surface, not one to paper over
    // with an empty object — that would silently drop a corpus's addressing.
    locator: RequirementLocatorSchema.parse({
      page: row.locatorPage,
      section: row.locatorSection,
      structuralKind: row.structuralKind,
      offsetStart: row.offsetStart,
      offsetEnd: row.offsetEnd,
      lineStart: row.lineStart,
      lineEnd: row.lineEnd,
      additional: row.locatorAdditional,
    }),
    parentId: row.parentId,
    ordinal: row.ordinal,
    provenance: row.provenance as SourceRequirement['provenance'],
    createdAt: row.createdAt.toISOString(),
  };
}

function toTailoringAssessment(row: StoredTailoringAssessmentRow): TailoringAssessment {
  return TailoringAssessmentSchema.parse({
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    sourceRequirementId: row.sourceRequirementId,
    applicability: row.applicability,
    tailoringSchemeId: row.tailoringSchemeId,
    code: row.code,
    rationale: row.rationale,
    adjudicatedByPersonId: row.adjudicatedByPersonId,
    adjudicatedAt: row.adjudicatedAt.toISOString(),
    supersedesAssessmentId: row.supersedesAssessmentId,
    supersededAt: row.supersededAt?.toISOString() ?? null,
    applicabilityRequestId: row.applicabilityRequestId ?? null,
    assistantRunId: row.assistantRunId,
    assistantProposalId: row.assistantProposalId,
  });
}

function toApplicabilityRequest(row: {
  id: string;
  organizationId: string;
  projectId: string;
  sourceRequirementId: string;
  proposedTailoringSchemeId: string | null;
  proposedCode: string | null;
  proposedRationale: string;
  supersedesAssessmentId: string | null;
  payloadDigest: string;
  requesterPersonId: string;
  requesterSessionId: string | null;
  requestedAt: Date;
}): TailoringApplicabilityRequest {
  return {
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    sourceRequirementId: row.sourceRequirementId,
    proposedApplicability: 'NOT_APPLICABLE',
    proposedTailoringSchemeId: row.proposedTailoringSchemeId,
    proposedCode: row.proposedCode,
    proposedRationale: row.proposedRationale,
    supersedesAssessmentId: row.supersedesAssessmentId,
    payloadDigest: row.payloadDigest,
    requesterPersonId: row.requesterPersonId,
    requesterSessionId: row.requesterSessionId,
    requestedAt: row.requestedAt.toISOString(),
  };
}

function toRequirementStatusAxis(row: StoredRequirementStatusAxisRow): RequirementStatusAxisRecord {
  return RequirementStatusAxisRecordSchema.parse({
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    sourceRequirementId: row.sourceRequirementId,
    axis: row.axis,
    status: row.status,
    rationale: row.rationale,
    recordedByPersonId: row.recordedByPersonId,
    recordedAt: row.recordedAt.toISOString(),
    supersedesAxisVersionId: row.supersedesAxisVersionId,
    supersededAt: row.supersededAt?.toISOString() ?? null,
  });
}

type CurrentAssessmentLike = StoredTailoringAssessmentRow;

/**
 * Build the additive M2.3 projection without changing the legacy assessment
 * contract. Only applicability may walk the decomposition tree; the three
 * independent status axes are always read from the exact requirement cell.
 */
function requirementStatusProjection(
  row: StoredRequirementRow,
  rowsById: ReadonlyMap<string, StoredRequirementRow>,
  assessmentsByRequirementId: ReadonlyMap<string, CurrentAssessmentLike>,
  approverPersonIdByRequestId: ReadonlyMap<string, string>,
  axesByCell: ReadonlyMap<string, StoredRequirementStatusAxisRow>,
) {
  const explicitAssessment = assessmentsByRequirementId.get(row.id);
  let applicability: RequirementApplicabilitySnapshot | null = explicitAssessment
    ? {
        value: explicitAssessment.applicability,
        source: 'EXPLICIT' as const,
        assessmentId: explicitAssessment.id,
        inheritedFromRequirementId: null,
        approverPersonId:
          explicitAssessment.applicabilityRequestId === null
            ? null
            : (approverPersonIdByRequestId.get(explicitAssessment.applicabilityRequestId) ?? null),
      }
    : null;

  let ancestor = row.parentId === null ? undefined : rowsById.get(row.parentId);

  while (applicability === null && ancestor !== undefined) {
    const ancestorAssessment = assessmentsByRequirementId.get(ancestor.id);

    if (ancestorAssessment !== undefined) {
      applicability = {
        value: ancestorAssessment.applicability,
        source: 'INHERITED' as const,
        assessmentId: ancestorAssessment.id,
        inheritedFromRequirementId: ancestor.id,
        approverPersonId:
          ancestorAssessment.applicabilityRequestId === null
            ? null
            : (approverPersonIdByRequestId.get(ancestorAssessment.applicabilityRequestId) ?? null),
      };
      break;
    }

    ancestor = ancestor.parentId === null ? undefined : rowsById.get(ancestor.parentId);
  }

  const axisSnapshot = (axis: 'IMPLEMENTATION' | 'VERIFICATION' | 'EVIDENCE') => {
    const stored = axesByCell.get(`${row.id}:${axis}`);

    if (stored === undefined) {
      return axis === 'IMPLEMENTATION'
        ? DEFAULT_REQUIREMENT_STATUS_PROJECTION.implementation
        : axis === 'VERIFICATION'
          ? DEFAULT_REQUIREMENT_STATUS_PROJECTION.verification
          : DEFAULT_REQUIREMENT_STATUS_PROJECTION.evidence;
    }

    return {
      status: stored.status,
      axisVersionId: stored.id,
      source: 'EXPLICIT' as const,
      recordedByPersonId: stored.recordedByPersonId,
      recordedAt: stored.recordedAt.toISOString(),
    };
  };

  return RequirementStatusProjectionSchema.parse({
    applicability: applicability ?? DEFAULT_REQUIREMENT_STATUS_PROJECTION.applicability,
    implementation: axisSnapshot('IMPLEMENTATION'),
    verification: axisSnapshot('VERIFICATION'),
    evidence: axisSnapshot('EVIDENCE'),
  });
}

function toMatrixRevisionArtifact(row: StoredMatrixRevisionArtifactRow): MatrixRevisionArtifact {
  return MatrixRevisionArtifactSchema.parse({
    id: row.id,
    matrixRevisionId: row.matrixRevisionId,
    format: row.format,
    contentSha256: row.contentSha256,
    rendererVersion: row.rendererVersion,
    createdAt: row.createdAt.toISOString(),
  });
}

function toMatrixRevision(
  row: StoredMatrixRevisionRow,
  artifacts: readonly StoredMatrixRevisionArtifactRow[] = [],
): MatrixRevision {
  return MatrixRevisionSchema.parse({
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    requirementSetId: row.requirementSetId,
    sourceDocumentRevisionId: row.sourceDocumentRevisionId,
    snapshotFormatVersion: row.snapshotFormatVersion,
    snapshot: MatrixRevisionSnapshotSchema.parse(row.snapshot),
    snapshotSha256: row.snapshotSha256,
    capturedByPersonId: row.capturedByPersonId,
    capturedAt: row.capturedAt.toISOString(),
    artifacts: artifacts.map(toMatrixRevisionArtifact),
  });
}

function toNarrativeDocumentArtifact(
  row: StoredNarrativeDocumentArtifactRow,
): NarrativeDocumentArtifact {
  return NarrativeDocumentArtifactSchema.parse({
    id: row.id,
    narrativeDocumentDraftId: row.narrativeDocumentDraftId,
    version: row.version,
    format: row.format,
    contentSha256: row.contentSha256,
    rendererVersion: row.rendererVersion,
    createdAt: row.createdAt.toISOString(),
  });
}

function toNarrativeDocumentDraft(
  row: StoredNarrativeDocumentDraftRow,
  artifacts: readonly StoredNarrativeDocumentArtifactRow[] = [],
): NarrativeDocumentDraft {
  return NarrativeDocumentDraftSchema.parse({
    id: row.id,
    organizationId: row.organizationId,
    matrixRevisionId: row.matrixRevisionId,
    kind: row.kind,
    version: row.version,
    // Parsed, not cast. The column is jsonb, so a stored document that no
    // longer satisfies the kind-discriminated content contract is a fault to
    // surface, never a value to hand a renderer wearing a type it lacks.
    content: NarrativeDocumentContentSchema.parse(row.content),
    createdByPersonId: row.createdByPersonId,
    createdAt: row.createdAt.toISOString(),
    updatedByPersonId: row.updatedByPersonId,
    updatedAt: row.updatedAt.toISOString(),
    artifacts: artifacts.map(toNarrativeDocumentArtifact),
  });
}

function renderNarrativeDocumentDocx(
  revision: MatrixRevision,
  content: NarrativeDocumentContent,
): Uint8Array {
  return content.kind === 'IMPLEMENTATION_GUIDE'
    ? renderImplementationGuideDocx(revision, content)
    : renderClosureRoadmapDocx(revision, content);
}

/**
 * The offending reference, or `null` when every named requirement and gap is
 * part of the frozen revision. A narrative may cover less than the frozen
 * record, never more: an id from outside the revision would present authored
 * commentary as if the immutable report contained its subject.
 */
/** @internal Pure reference invariant helper, unit-tested beside this store. */
export function invalidNarrativeDocumentReference(
  snapshot: MatrixRevisionSnapshot,
  content: NarrativeDocumentContent,
): string | null {
  if (content.kind === 'IMPLEMENTATION_GUIDE') {
    const requirementIds = new Set(
      snapshot.requirements.map((requirement) => canonicalUuid(requirement.id)),
    );

    for (const narrative of content.requirementNarratives) {
      if (!requirementIds.has(canonicalUuid(narrative.sourceRequirementId))) {
        return `Requirement ${narrative.sourceRequirementId} is not part of the frozen matrix revision.`;
      }
    }

    return null;
  }

  const gapIds = new Set(
    snapshot.requirements
      .map((requirement) => requirement.assessment?.gap?.id)
      .filter((gapId): gapId is string => gapId !== undefined)
      .map(canonicalUuid),
  );

  for (const gate of content.gates) {
    for (const workPackage of gate.workPackages) {
      for (const gapId of workPackage.gapIds) {
        if (!gapIds.has(canonicalUuid(gapId))) {
          return `Gap ${gapId} is not part of the frozen matrix revision.`;
        }
      }
    }
  }

  return null;
}

function toRequirementSetSummary(row: StoredRequirementSetRow): RequirementSetSummary {
  return RequirementSetSummarySchema.parse({
    id: row.id,
    documentRevisionId: row.documentRevisionId,
    sourceFileName: row.sourceFileName,
    requirementCount: row.requirementCount,
    createdAt: row.createdAt.toISOString(),
  });
}

function toTailoringCodeDefinition(row: StoredTailoringCodeRow): TailoringCodeDefinition {
  return TailoringCodeDefinitionSchema.parse({
    id: row.codeId,
    label: row.label,
    definition: row.definition,
    requiresRationale: row.requiresRationale,
    requiresEvidence: row.requiresEvidence,
    countsAsGap: row.countsAsGap,
    requiresExternalAcceptance: row.requiresExternalAcceptance,
    isTerminal: row.isTerminal,
  });
}

function toTailoringSchemeAdministration(
  scheme: StoredTailoringSchemeRow,
  codes: readonly StoredTailoringCodeRow[],
): TailoringSchemeAdministration {
  return TailoringSchemeAdministrationSchema.parse({
    id: scheme.id,
    projectId: scheme.projectId,
    name: scheme.name,
    description: scheme.description,
    isActive: scheme.isActive,
    createdAt: scheme.createdAt.toISOString(),
    codes: codes.map(toTailoringCodeDefinition),
  });
}

function toEvidenceSummary(row: StoredEvidenceRow): TailoringEvidenceSummary {
  return TailoringEvidenceSummarySchema.parse({
    id: row.id,
    projectId: row.projectId,
    sourceRequirementId: row.sourceRequirementId,
    tailoringAssessmentId: row.tailoringAssessmentId,
    artifactDocumentRevisionId: row.artifactDocumentRevisionId,
    summary: row.summary,
    sourceLabel: row.sourceLabel,
  });
}

function toGapWorkItem(row: StoredGapWorkItemRow): GapWorkItem {
  return GapWorkItemSchema.parse({
    id: row.id,
    gapId: row.gapId,
    workItemId: row.workItemId,
    linkType: row.linkType,
    createdAt: row.createdAt.toISOString(),
  });
}

function toGap(row: StoredGapRow, closureActions: readonly StoredGapWorkItemRow[] = []): Gap {
  return GapSchema.parse({
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    sourceRequirementId: row.sourceRequirementId,
    tailoringAssessmentId: row.tailoringAssessmentId,
    condition: row.condition,
    requiresExternalAcceptance: row.requiresExternalAcceptance,
    state: row.state,
    supersedesGapId: row.supersedesGapId,
    supersededAt: row.supersededAt?.toISOString() ?? null,
    closedAt: row.closedAt?.toISOString() ?? null,
    closedByPersonId: row.closedByPersonId,
    closureRationale: row.closureRationale,
    externalAcceptanceReference: row.externalAcceptanceReference,
    externalAcceptedAt: row.externalAcceptedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    closureActions: closureActions.map(toGapWorkItem),
  });
}

function toEvidenceArtifact(row: StoredEvidenceArtifactRow): TailoringEvidenceArtifact {
  return TailoringEvidenceArtifactSchema.parse({
    id: row.id,
    documentNumber: row.document.documentNumber,
    documentTitle: row.document.title,
    revisionLabel: row.revisionLabel,
    contentHashAlgorithm: row.contentHashAlgorithm,
    contentHashDigest: row.contentHashDigest,
  });
}

/** PostgreSQL UUID equality is case-insensitive; lock keys must be too. */
function canonicalUuid(value: string): string {
  return value.toLowerCase();
}

/**
 * Derive display depth without recursion: an imported set may validly contain
 * 5,000 requirements, and a deep chain must not consume the JavaScript stack.
 * A cross-set or cyclic parent is impossible through the tenant-carrying
 * foreign key, so reaching either condition here means a database invariant
 * was bypassed and must be surfaced rather than rendered misleadingly.
 */
/** @internal Derives display hierarchy while surfacing corrupted source rows. */
export function depthByRequirementId(
  requirements: readonly StoredRequirementRow[],
): ReadonlyMap<string, number> {
  const byId = new Map(requirements.map((requirement) => [requirement.id, requirement]));
  const depthById = new Map<string, number>();

  for (const requirement of requirements) {
    if (depthById.has(requirement.id)) {
      continue;
    }

    const path: StoredRequirementRow[] = [];
    const positions = new Set<string>();
    let cursor: StoredRequirementRow | undefined = requirement;
    let baseDepth = -1;

    while (cursor) {
      const knownDepth = depthById.get(cursor.id);

      if (knownDepth !== undefined) {
        baseDepth = knownDepth;
        break;
      }

      if (positions.has(cursor.id)) {
        throw new Error('Requirement set contains a parent cycle.');
      }

      positions.add(cursor.id);
      path.push(cursor);

      if (cursor.parentId === null) {
        break;
      }

      cursor = byId.get(cursor.parentId);

      if (!cursor) {
        throw new Error('Requirement set contains a parent outside the selected set.');
      }
    }

    for (const pathRequirement of [...path].reverse()) {
      baseDepth += 1;
      depthById.set(pathRequirement.id, baseDepth);
    }
  }

  return depthById;
}

@Injectable()
export class PrismaTailoringStore implements TailoringStore {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
    @Inject(AuditService)
    private readonly audit: AuditService,
    @Optional()
    @Inject(PrismaTailoringAssistantStore)
    private readonly assistantStore?: PrismaTailoringAssistantStore,
  ) {}

  async findDocumentRevision(
    organizationId: string,
    documentRevisionId: string,
  ): Promise<{ id: string } | null> {
    // Scoped by tenant in the *query*, not filtered afterwards. Invariant 5 is
    // "organization_id on every row and every query"; a where-clause added later
    // is a query that was briefly wrong.
    //
    // State is part of the same query for the same reason it is part of the
    // product's premise: a requirement set is frozen against its source, and a
    // draft revision's content is still editable. Importing against one would
    // produce requirements whose "verbatim" text can diverge from the document
    // they claim to quote, with nothing recording that it happened.
    const revision = await this.prisma.documentRevision.findFirst({
      where: {
        id: documentRevisionId,
        organizationId,
        state: { in: [...CONTENT_FROZEN_STATES] },
      },
      select: { id: true },
    });

    return revision;
  }

  async findRequirementSetByFileHash(
    organizationId: string,
    documentRevisionId: string,
    sourceFileSha256: string,
  ): Promise<ExistingRequirementSet | null> {
    const existing = await this.prisma.requirementSet.findFirst({
      where: {
        organizationId,
        documentRevisionId,
        sourceFileSha256,
        ingestionOrigin: 'STRUCTURED_IMPORT',
      },
      select: { id: true, requirementCount: true },
    });

    return existing;
  }

  /**
   * The set, its requirements and the `ActivityEvent`, in one transaction.
   *
   * Invariant 1: a ★ mutation and its audit record commit together or not at
   * all. An import that landed with no event would be a matrix nobody can
   * account for, and an event with no import would be a lie.
   */
  async createRequirementSet(write: RequirementSetWrite): Promise<RequirementImportResult> {
    const requirementSetId = uuidv7();

    // Ids are assigned up front so every parent link can be resolved *before*
    // the insert, and the rows go in already linked.
    //
    // The previous version inserted with `parentId: null` and issued an UPDATE
    // per parented row. That could never have worked: the same slice installs a
    // whole-row immutability trigger on this table, so every one of those
    // updates would have aborted the transaction and no hierarchical import
    // could ever have succeeded. The fake-store tests could not see it, because
    // a fake has no triggers. Two reviewers found it independently.
    const idsByOrdinal = new Map<number, string>();

    for (const item of write.requirements) {
      if (idsByOrdinal.has(item.ordinal)) {
        throw new Error(`Requirement import repeats ordinal ${String(item.ordinal)}.`);
      }

      idsByOrdinal.set(item.ordinal, uuidv7());
    }

    const rows: RequirementInsertRow[] = parentFirst(write.requirements).map((item) => ({
      id: requiredId(idsByOrdinal, item.ordinal),
      organizationId: write.organizationId,
      requirementSetId,
      documentRevisionId: write.documentRevisionId,
      sourceTag: item.row.sourceTag,
      verbatimText: item.row.verbatimText,
      sourceModality: item.row.sourceModality,
      locatorPage: item.row.page,
      locatorSection: item.row.section,
      structuralKind: item.row.structuralKind as RequirementInsertRow['structuralKind'],
      offsetStart: item.row.offsetStart,
      offsetEnd: item.row.offsetEnd,
      lineStart: item.row.lineStart,
      lineEnd: item.row.lineEnd,
      locatorAdditional: item.row.additional,
      parentId: item.parentOrdinal === null ? null : requiredId(idsByOrdinal, item.parentOrdinal),
      ordinal: item.ordinal,
      provenance: 'STRUCTURED_IMPORT' as const,
    }));

    try {
      await this.prisma.$transaction(
        async (transaction) => {
          await transaction.requirementSet.create({
            data: {
              id: requirementSetId,
              organizationId: write.organizationId,
              documentRevisionId: write.documentRevisionId,
              sourceFileSha256: write.sourceFileSha256,
              sourceFileName: write.sourceFileName,
              ingestionOrigin: 'STRUCTURED_IMPORT',
              importedByPersonId: write.importedByPersonId,
              requirementCount: write.requirements.length,
            },
          });

          // `ordinal` preserves file order, while this write is parent-first.
          // That distinction matters at 5,000 rows: Prisma may split one
          // createMany call into multiple INSERTs, and each immediate foreign-key
          // check must already be able to see the parent.
          await transaction.sourceRequirement.createMany({ data: rows });

          await this.audit.record(transaction, {
            organizationId: write.organizationId,
            actorPersonId: write.importedByPersonId,
            actorSessionId: write.actorSessionId,
            action: 'tailoring.requirements.import',
            objectType: 'RequirementSet',
            objectId: requirementSetId,
            summary: `Imported ${write.requirements.length} requirements from ${write.sourceFileName}`,
            details: {
              sourceFileSha256: write.sourceFileSha256,
              documentRevisionId: write.documentRevisionId,
              requirementCount: write.requirements.length,
            },
          });
        },
        { timeout: REQUIREMENT_IMPORT_TRANSACTION_TIMEOUT_MS },
      );
    } catch (error) {
      // Two identical imports racing: both pass the pre-transaction hash probe,
      // and the loser hits the unique key on
      // (organization_id, document_revision_id, source_file_sha256).
      //
      // That is the idempotency rule doing its job, so the loser is told what
      // the winner did rather than handed a constraint error. Anything else is
      // rethrown — swallowing unknown failures here would turn a broken import
      // into a silent success.
      if (!isUniqueViolation(error)) {
        throw error;
      }

      const winner = await this.findRequirementSetByFileHash(
        write.organizationId,
        write.documentRevisionId,
        write.sourceFileSha256,
      );

      if (winner === null) {
        throw error;
      }

      return {
        accepted: true,
        documentRevisionId: write.documentRevisionId,
        sourceFileSha256: write.sourceFileSha256,
        importedCount: winner.requirementCount,
        alreadyImported: true,
        problems: [],
      };
    }

    return {
      accepted: true,
      documentRevisionId: write.documentRevisionId,
      sourceFileSha256: write.sourceFileSha256,
      importedCount: write.requirements.length,
      alreadyImported: false,
      problems: [],
    };
  }

  async listRequirements(
    organizationId: string,
    requirementSetId: string,
  ): Promise<SourceRequirement[]> {
    const rows = await this.prisma.sourceRequirement.findMany({
      where: { organizationId, requirementSetId },
      orderBy: { ordinal: 'asc' },
    });

    return rows.map((row) => toSourceRequirement(row as StoredRequirementRow));
  }

  async listRequirementSets(
    organizationId: string,
    projectId: string,
  ): Promise<RequirementSetSummary[]> {
    // Listing source choices has the same project-context gate as reading a
    // matrix. We intentionally do not infer which one governs this project.
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, organizationId },
      select: { id: true },
    });

    if (project === null) {
      return [];
    }

    const rows = await this.prisma.requirementSet.findMany({
      where: { organizationId },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      select: {
        id: true,
        documentRevisionId: true,
        sourceFileName: true,
        requirementCount: true,
        createdAt: true,
      },
    });

    return rows.map((row) => toRequirementSetSummary(row as StoredRequirementSetRow));
  }

  async matrix(organizationId: string, query: TailoringMatrixQuery): Promise<MatrixRow[]> {
    // A project does not own one canonical requirement set. The selected set is
    // explicit in the command, but the project still gates the entire read so
    // an id from another tenant produces no observable matrix.
    const project = await this.prisma.project.findFirst({
      where: { id: query.projectId, organizationId },
      select: { id: true },
    });

    if (project === null) {
      return [];
    }

    const rows = await this.prisma.sourceRequirement.findMany({
      where: { organizationId, requirementSetId: query.requirementSetId },
      orderBy: { ordinal: 'asc' },
      include: {
        assessments: {
          where: {
            organizationId,
            projectId: query.projectId,
            supersededAt: null,
          },
          orderBy: { adjudicatedAt: 'desc' },
          take: 1,
        },
      },
    });
    const depths = depthByRequirementId(rows as StoredRequirementRow[]);
    const currentAssessments = rows
      .map((row) => row.assessments[0] as StoredTailoringAssessmentRow | undefined)
      .filter((assessment): assessment is StoredTailoringAssessmentRow => assessment !== undefined);
    const currentAssessmentByRequirementId = new Map(
      currentAssessments.map((assessment) => [assessment.sourceRequirementId, assessment]),
    );
    const currentStatusAxes = await this.prisma.requirementStatusAxisRecord.findMany({
      where: {
        organizationId,
        projectId: query.projectId,
        sourceRequirementId: { in: rows.map((row) => row.id) },
        supersededAt: null,
      },
    });
    const currentStatusAxesByCell = new Map(
      currentStatusAxes.map((axis) => [
        `${axis.sourceRequirementId}:${axis.axis}`,
        axis as StoredRequirementStatusAxisRow,
      ]),
    );
    const rowsById = new Map(
      (rows as StoredRequirementRow[]).map((requirement) => [requirement.id, requirement]),
    );
    const currentAssessmentIds = currentAssessments.map((assessment) => assessment.id);
    const currentApplicabilityRequestIds = currentAssessments
      .map((assessment) => assessment.applicabilityRequestId)
      .filter((requestId): requestId is string => requestId !== null);
    const schemeIds = [
      ...new Set(
        currentAssessments
          .map((assessment) => assessment.tailoringSchemeId)
          .filter((schemeId): schemeId is string => schemeId !== null),
      ),
    ];
    const [assistantRuns, activeTailoringScheme]: [
      ReadonlyMap<string, AssistantRunSummary>,
      TailoringScheme | null,
    ] =
      this.assistantStore === undefined
        ? [new Map(), null]
        : await Promise.all([
            this.assistantStore.latestRunSummaries(
              organizationId,
              query.projectId,
              query.requirementSetId,
              rows.map((row) => row.id),
            ),
            this.assistantStore.activeTailoringScheme(organizationId, query.projectId),
          ]);

    const [codeRows, evidenceRows, gapRows, approvalRows] = await Promise.all([
      schemeIds.length === 0
        ? Promise.resolve([])
        : this.prisma.tailoringCode.findMany({
            where: { organizationId, tailoringSchemeId: { in: schemeIds } },
          }),
      currentAssessmentIds.length === 0
        ? Promise.resolve([])
        : this.prisma.tailoringEvidenceLink.findMany({
            where: {
              organizationId,
              tailoringAssessmentId: { in: currentAssessmentIds },
              artifactDocumentRevisionId: { not: null },
            },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          }),
      currentAssessmentIds.length === 0
        ? Promise.resolve([])
        : this.prisma.gap.findMany({
            where: { organizationId, tailoringAssessmentId: { in: currentAssessmentIds } },
          }),
      currentApplicabilityRequestIds.length === 0
        ? Promise.resolve([])
        : this.prisma.tailoringApplicabilityApproval.findMany({
            where: { organizationId, requestId: { in: currentApplicabilityRequestIds } },
            select: { requestId: true, approverPersonId: true },
          }),
    ]);
    const gapIds = gapRows.map((gap) => gap.id);
    const closureActionRows =
      gapIds.length === 0
        ? []
        : await this.prisma.gapWorkItem.findMany({
            where: { organizationId, gapId: { in: gapIds } },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          });
    const codeBySchemeAndId = new Map(
      codeRows.map((code) => [
        `${code.tailoringSchemeId}:${code.codeId}`,
        toTailoringCodeDefinition(code as StoredTailoringCodeRow),
      ]),
    );
    const approverPersonIdByRequestId = new Map(
      approvalRows.map((approval) => [approval.requestId, approval.approverPersonId]),
    );
    const evidenceByAssessment = new Map<string, TailoringEvidenceSummary[]>();

    for (const evidence of evidenceRows) {
      if (evidence.tailoringAssessmentId === null) {
        continue;
      }

      const existing = evidenceByAssessment.get(evidence.tailoringAssessmentId) ?? [];
      existing.push(toEvidenceSummary(evidence as StoredEvidenceRow));
      evidenceByAssessment.set(evidence.tailoringAssessmentId, existing);
    }

    const closureActionsByGap = new Map<string, StoredGapWorkItemRow[]>();

    for (const closureAction of closureActionRows) {
      const existing = closureActionsByGap.get(closureAction.gapId) ?? [];
      existing.push(closureAction as StoredGapWorkItemRow);
      closureActionsByGap.set(closureAction.gapId, existing);
    }

    const gapByAssessment = new Map(
      gapRows.map((gap) => [
        gap.tailoringAssessmentId,
        toGap(gap as StoredGapRow, closureActionsByGap.get(gap.id) ?? []),
      ]),
    );

    return rows.map((row) => {
      const assessmentRow = row.assessments[0] as StoredTailoringAssessmentRow | undefined;
      const assessment = assessmentRow === undefined ? null : toTailoringAssessment(assessmentRow);
      const assessmentCode =
        assessment?.tailoringSchemeId && assessment.code
          ? (codeBySchemeAndId.get(`${assessment.tailoringSchemeId}:${assessment.code}`) ?? null)
          : null;

      return MatrixRowSchema.parse({
        requirement: toSourceRequirement(row as StoredRequirementRow),
        assessment,
        requirementStatus: requirementStatusProjection(
          row as StoredRequirementRow,
          rowsById,
          currentAssessmentByRequirementId,
          approverPersonIdByRequestId,
          currentStatusAxesByCell,
        ),
        assessmentCode,
        evidenceLinks: assessment === null ? [] : (evidenceByAssessment.get(assessment.id) ?? []),
        gap: assessment === null ? null : (gapByAssessment.get(assessment.id) ?? null),
        activeTailoringScheme,
        assistantRun: assistantRuns.get(row.id) ?? null,
        depth: depths.get(row.id),
      });
    });
  }

  async freezeMatrixRevision(
    write: MatrixRevisionFreezeWrite,
  ): Promise<FreezeMatrixRevisionResult> {
    const organizationId = canonicalUuid(write.organizationId);
    const projectId = canonicalUuid(write.request.projectId);
    const requirementSetId = canonicalUuid(write.request.requirementSetId);
    const matrixRevisionId = uuidv7();

    // The materializer deliberately raises if a selector is unavailable: that
    // protects direct SQL writers from manufacturing an empty report. Resolve
    // the same tenant-scoped existence facts first so the service can preserve
    // its non-enumerating NOT_FOUND contract for an ordinary API caller.
    const [project, requirementSet] = await Promise.all([
      this.prisma.project.findFirst({
        where: { id: projectId, organizationId },
        select: { id: true },
      }),
      this.prisma.requirementSet.findFirst({
        where: { id: requirementSetId, organizationId },
        select: { id: true },
      }),
    ]);

    if (project === null || requirementSet === null) {
      return { kind: 'NOT_FOUND' } as const;
    }

    return this.prisma.$transaction(
      async (transaction) => {
        // Serialize freezes for this logical matrix. The lock closes the race
        // between checking the content digest and inserting an immutable row,
        // so concurrent retries coalesce just like sequential retries.
        const freezeLockKey = `${organizationId}:${projectId}:${requirementSetId}:matrix-revision`;
        await transaction.$executeRaw`
          SELECT pg_advisory_xact_lock(hashtextextended(${freezeLockKey}, 0))
        `;

        // Both the preflight and the insert trigger observe one PostgreSQL
        // snapshot. Without Repeatable Read, a human reassessment committed
        // between these operations would create a needless mismatch rather
        // than producing a truthful, point-in-time report.
        const materializations = await transaction.$queryRaw<MatrixRevisionMaterializationRow[]>`
          SELECT
            transaction_timestamp() AS "capturedAt",
            "source_document_revision_id" AS "sourceDocumentRevisionId",
            "snapshot",
            "sha256" AS "snapshotSha256"
          FROM forgeops_matrix_revision_materialization(
            ${organizationId},
            ${projectId},
            ${requirementSetId}
          )
        `;
        const materialization = materializations[0];

        if (materialization === undefined) {
          return { kind: 'NOT_FOUND' } as const;
        }

        // Parse before inserting. A database/function migration drift should
        // surface as a server fault here, never reach a caller as an untyped
        // report that a renderer might quietly reinterpret.
        const snapshot = MatrixRevisionSnapshotSchema.parse(materialization.snapshot);
        const existing = await transaction.matrixRevision.findFirst({
          where: {
            organizationId,
            projectId,
            requirementSetId,
            sourceDocumentRevisionId: materialization.sourceDocumentRevisionId,
            snapshotFormatVersion: 'forgeops.matrix-revision/v1',
            snapshotSha256: materialization.snapshotSha256,
          },
          orderBy: [{ capturedAt: 'desc' }, { id: 'desc' }],
        });

        if (existing !== null) {
          const artifacts = await transaction.matrixRevisionArtifact.findMany({
            where: { organizationId, matrixRevisionId: existing.id },
            orderBy: [{ format: 'asc' }, { id: 'asc' }],
          });
          const requiredArtifactFormats = ['CSV', 'XLSX', 'DOCX'] as const;
          const hasCompleteArtifactSet = requiredArtifactFormats.every((format) =>
            artifacts.some((artifact) => artifact.format === format),
          );

          // A legacy/incomplete row is not a valid coalescing target. Let the
          // current path materialize the complete artifact set instead of
          // returning a revision that cannot satisfy current export contracts.
          if (hasCompleteArtifactSet) {
            return {
              kind: 'FROZEN',
              revision: toMatrixRevision(
                existing as StoredMatrixRevisionRow,
                artifacts as StoredMatrixRevisionArtifactRow[],
              ),
            } as const;
          }
        }

        const revisionForRender = MatrixRevisionSchema.parse({
          id: matrixRevisionId,
          organizationId,
          projectId,
          requirementSetId,
          sourceDocumentRevisionId: materialization.sourceDocumentRevisionId,
          snapshotFormatVersion: 'forgeops.matrix-revision/v1',
          snapshot,
          snapshotSha256: materialization.snapshotSha256,
          capturedByPersonId: write.actorPersonId,
          capturedAt: materialization.capturedAt.toISOString(),
          artifacts: [],
        });
        const renderedArtifacts: readonly {
          format: MatrixRevisionArtifactFormat;
          content: Uint8Array;
        }[] = [
          { format: 'CSV', content: renderMatrixRevisionCsv(revisionForRender) },
          { format: 'XLSX', content: renderMatrixRevisionXlsx(revisionForRender) },
          { format: 'DOCX', content: renderClosureReportDocx(revisionForRender) },
        ];
        const revision = await transaction.matrixRevision.create({
          data: {
            id: matrixRevisionId,
            organizationId,
            projectId,
            requirementSetId,
            sourceDocumentRevisionId: materialization.sourceDocumentRevisionId,
            snapshotFormatVersion: 'forgeops.matrix-revision/v1',
            snapshot,
            snapshotSha256: materialization.snapshotSha256,
            capturedByPersonId: write.actorPersonId,
            capturedSessionId: write.actorSessionId,
            capturedAt: materialization.capturedAt,
          },
        });
        await transaction.matrixRevisionArtifact.createMany({
          data: renderedArtifacts.map((artifact) => ({
            id: uuidv7(),
            organizationId,
            matrixRevisionId,
            format: artifact.format,
            content: Buffer.from(artifact.content),
            contentSha256: sha256Hex(artifact.content),
            rendererVersion: MATRIX_REVISION_ARTIFACT_RENDERER_VERSION,
          })),
        });
        const artifactRows = await transaction.matrixRevisionArtifact.findMany({
          where: { organizationId, matrixRevisionId },
          orderBy: [{ format: 'asc' }, { id: 'asc' }],
        });
        const frozen = toMatrixRevision(
          revision as StoredMatrixRevisionRow,
          artifactRows as StoredMatrixRevisionArtifactRow[],
        );

        await this.audit.record(transaction, {
          organizationId,
          actorPersonId: write.actorPersonId,
          actorSessionId: write.actorSessionId,
          action: 'tailoring.matrix_revisions.frozen',
          objectType: 'MatrixRevision',
          objectId: frozen.id,
          summary: `Froze tailoring matrix revision for requirement set ${requirementSetId}`,
          details: {
            projectId,
            requirementSetId,
            sourceDocumentRevisionId: frozen.sourceDocumentRevisionId,
            snapshotFormatVersion: frozen.snapshotFormatVersion,
            snapshotSha256: frozen.snapshotSha256,
          },
        });

        return { kind: 'FROZEN', revision: frozen } as const;
      },
      // READ COMMITTED takes a fresh snapshot after an advisory-lock wait,
      // so a waiter observes the winner before the coalescing lookup.
      { isolationLevel: 'ReadCommitted' },
    );
  }

  async listMatrixRevisions(
    organizationId: string,
    query: MatrixRevisionListQuery,
  ): Promise<MatrixRevision[]> {
    const rows = await this.prisma.matrixRevision.findMany({
      where: {
        organizationId: canonicalUuid(organizationId),
        projectId: canonicalUuid(query.projectId),
        requirementSetId: canonicalUuid(query.requirementSetId),
      },
      orderBy: [{ capturedAt: 'desc' }, { id: 'desc' }],
      take: MAX_MATRIX_REVISION_HISTORY,
    });

    const revisionIds = rows.map((row) => row.id);
    const artifactRows =
      revisionIds.length === 0
        ? []
        : await this.prisma.matrixRevisionArtifact.findMany({
            where: {
              organizationId: canonicalUuid(organizationId),
              matrixRevisionId: { in: revisionIds },
            },
            orderBy: [{ format: 'asc' }, { id: 'asc' }],
          });
    const artifactsByRevision = new Map<string, StoredMatrixRevisionArtifactRow[]>();

    for (const artifact of artifactRows) {
      const artifacts = artifactsByRevision.get(artifact.matrixRevisionId) ?? [];
      artifacts.push(artifact as StoredMatrixRevisionArtifactRow);
      artifactsByRevision.set(artifact.matrixRevisionId, artifacts);
    }

    return rows.map((row) =>
      toMatrixRevision(row as StoredMatrixRevisionRow, artifactsByRevision.get(row.id) ?? []),
    );
  }

  async findMatrixRevision(
    organizationId: string,
    matrixRevisionId: string,
  ): Promise<MatrixRevision | null> {
    const row = await this.prisma.matrixRevision.findFirst({
      where: {
        organizationId: canonicalUuid(organizationId),
        id: canonicalUuid(matrixRevisionId),
      },
    });

    if (row === null) {
      return null;
    }

    const artifacts = await this.prisma.matrixRevisionArtifact.findMany({
      where: { organizationId: canonicalUuid(organizationId), matrixRevisionId: row.id },
      orderBy: [{ format: 'asc' }, { id: 'asc' }],
    });

    return toMatrixRevision(
      row as StoredMatrixRevisionRow,
      artifacts as StoredMatrixRevisionArtifactRow[],
    );
  }

  async findMatrixRevisionArtifact(
    organizationId: string,
    matrixRevisionId: string,
    format: MatrixRevisionArtifactFormat,
  ): Promise<MatrixRevisionArtifactDownload | null> {
    const row = await this.prisma.matrixRevisionArtifact.findFirst({
      where: {
        organizationId: canonicalUuid(organizationId),
        matrixRevisionId: canonicalUuid(matrixRevisionId),
        format,
      },
    });

    return row === null
      ? null
      : {
          artifact: toMatrixRevisionArtifact(row as StoredMatrixRevisionArtifactRow),
          content: new Uint8Array(row.content),
        };
  }

  async findNarrativeDocumentDraft(
    organizationId: string,
    matrixRevisionId: string,
    kind: NarrativeDocumentKind,
  ): Promise<NarrativeDocumentDraft | null> {
    const row = await this.prisma.narrativeDocumentDraft.findFirst({
      where: {
        organizationId: canonicalUuid(organizationId),
        matrixRevisionId: canonicalUuid(matrixRevisionId),
        kind,
      },
    });

    if (row === null) {
      return null;
    }

    const artifacts = await this.prisma.narrativeDocumentArtifact.findMany({
      where: { organizationId: canonicalUuid(organizationId), narrativeDocumentDraftId: row.id },
      orderBy: [{ version: 'asc' }, { id: 'asc' }],
    });

    return toNarrativeDocumentDraft(
      row as StoredNarrativeDocumentDraftRow,
      artifacts as StoredNarrativeDocumentArtifactRow[],
    );
  }

  async createNarrativeDocumentDraft(
    write: NarrativeDocumentCreateWrite,
  ): Promise<CreateNarrativeDocumentDraftResult> {
    const organizationId = canonicalUuid(write.organizationId);
    const matrixRevisionId = canonicalUuid(write.matrixRevisionId);

    try {
      return await this.prisma.$transaction(async (transaction) => {
        const revisionRow = await transaction.matrixRevision.findFirst({
          where: { organizationId, id: matrixRevisionId },
        });

        if (revisionRow === null) {
          return { kind: 'NOT_FOUND' } as const;
        }

        const existing = await transaction.narrativeDocumentDraft.findFirst({
          where: { organizationId, matrixRevisionId, kind: write.kind },
        });

        if (existing !== null) {
          const artifacts = await transaction.narrativeDocumentArtifact.findMany({
            where: { organizationId, narrativeDocumentDraftId: existing.id },
            orderBy: [{ version: 'asc' }, { id: 'asc' }],
          });
          return {
            kind: 'EXISTING',
            draft: toNarrativeDocumentDraft(
              existing as StoredNarrativeDocumentDraftRow,
              artifacts as StoredNarrativeDocumentArtifactRow[],
            ),
          } as const;
        }

        const revision = toMatrixRevision(revisionRow as StoredMatrixRevisionRow);
        const content = NarrativeDocumentContentSchema.parse(
          defaultNarrativeDocumentContent(write.kind),
        );
        const narrativeDocumentDraftId = uuidv7();
        const draftRow = await transaction.narrativeDocumentDraft.create({
          data: {
            id: narrativeDocumentDraftId,
            organizationId,
            matrixRevisionId,
            kind: write.kind,
            version: 1,
            content,
            createdByPersonId: write.actorPersonId,
            createdSessionId: write.actorSessionId,
            updatedByPersonId: write.actorPersonId,
            updatedSessionId: write.actorSessionId,
          },
        });
        const docx = renderNarrativeDocumentDocx(revision, content);
        const docxSha256 = sha256Hex(docx);
        const artifactRow = await transaction.narrativeDocumentArtifact.create({
          data: {
            id: uuidv7(),
            organizationId,
            narrativeDocumentDraftId,
            version: 1,
            format: 'DOCX',
            content: Buffer.from(docx),
            contentSha256: docxSha256,
            rendererVersion: NARRATIVE_DOCUMENT_ARTIFACT_RENDERER_VERSION,
          },
        });
        const draft = toNarrativeDocumentDraft(draftRow as StoredNarrativeDocumentDraftRow, [
          artifactRow as StoredNarrativeDocumentArtifactRow,
        ]);

        await this.audit.record(transaction, {
          organizationId,
          actorPersonId: write.actorPersonId,
          actorSessionId: write.actorSessionId,
          action: 'tailoring.narrative_documents.created',
          objectType: 'NarrativeDocumentDraft',
          objectId: draft.id,
          summary: `Created ${write.kind} narrative document draft for matrix revision ${matrixRevisionId}`,
          details: {
            matrixRevisionId,
            kind: write.kind,
            version: draft.version,
            artifactSha256: docxSha256,
            rendererVersion: NARRATIVE_DOCUMENT_ARTIFACT_RENDERER_VERSION,
          },
        });

        return { kind: 'CREATED', draft } as const;
      });
    } catch (error) {
      // A concurrent create is idempotent from the user's perspective. The
      // unique tenant/revision/kind key remains the database authority.
      if (!isUniqueViolation(error)) {
        throw error;
      }

      const existing = await this.findNarrativeDocumentDraft(
        organizationId,
        matrixRevisionId,
        write.kind,
      );
      if (existing === null) {
        throw error;
      }

      return { kind: 'EXISTING', draft: existing };
    }
  }

  async updateNarrativeDocumentDraft(
    write: NarrativeDocumentUpdateWrite,
  ): Promise<UpdateNarrativeDocumentDraftResult> {
    const organizationId = canonicalUuid(write.organizationId);
    const narrativeDocumentDraftId = canonicalUuid(write.narrativeDocumentDraftId);

    return this.prisma.$transaction(async (transaction) => {
      const current = await transaction.narrativeDocumentDraft.findFirst({
        where: { organizationId, id: narrativeDocumentDraftId },
      });

      if (current === null) {
        return { kind: 'NOT_FOUND' } as const;
      }

      if (current.version !== write.request.expectedVersion) {
        return { kind: 'VERSION_CONFLICT', currentVersion: current.version } as const;
      }

      const nextContent = NarrativeDocumentContentSchema.parse(write.request.content);

      if (nextContent.kind !== current.kind) {
        // The kind is the draft's immutable identity, not an editable field.
        // Accepting a cross-kind body would silently turn one deliverable
        // into the other under the same id and version history.
        return { kind: 'KIND_MISMATCH' } as const;
      }

      const revisionRow = await transaction.matrixRevision.findFirst({
        where: { organizationId, id: current.matrixRevisionId },
      });

      if (revisionRow === null) {
        // The foreign key makes this unreachable without database corruption,
        // but report the ordinary absence rather than rendering from anything
        // other than the draft's immutable parent revision.
        return { kind: 'NOT_FOUND' } as const;
      }

      const revision = toMatrixRevision(revisionRow as StoredMatrixRevisionRow);
      const invalidReference = invalidNarrativeDocumentReference(revision.snapshot, nextContent);

      if (invalidReference !== null) {
        return { kind: 'INVALID_REFERENCE', message: invalidReference } as const;
      }

      const nextVersion = current.version + 1;
      const updated = await transaction.narrativeDocumentDraft.updateMany({
        where: {
          organizationId,
          id: narrativeDocumentDraftId,
          version: write.request.expectedVersion,
        },
        data: {
          version: nextVersion,
          content: nextContent,
          updatedByPersonId: write.actorPersonId,
          updatedSessionId: write.actorSessionId,
        },
      });

      if (updated.count !== 1) {
        // A draft cannot disappear after its locked read: immutable artifact
        // history references it and database triggers reject its removal.
        // Treat any violation of that invariant as a store fault instead of
        // manufacturing a version from the caller's stale request.
        const latest = await transaction.narrativeDocumentDraft.findFirstOrThrow({
          where: { organizationId, id: narrativeDocumentDraftId },
          select: { version: true },
        });
        return {
          kind: 'VERSION_CONFLICT',
          currentVersion: latest.version,
        } as const;
      }

      const docx = renderNarrativeDocumentDocx(revision, nextContent);
      const artifactRow = await transaction.narrativeDocumentArtifact.create({
        data: {
          id: uuidv7(),
          organizationId,
          narrativeDocumentDraftId,
          version: nextVersion,
          format: 'DOCX',
          content: Buffer.from(docx),
          contentSha256: sha256Hex(docx),
          rendererVersion: NARRATIVE_DOCUMENT_ARTIFACT_RENDERER_VERSION,
        },
      });
      const updatedRow = await transaction.narrativeDocumentDraft.findFirstOrThrow({
        where: { organizationId, id: narrativeDocumentDraftId },
      });
      const existingArtifacts = await transaction.narrativeDocumentArtifact.findMany({
        where: { organizationId, narrativeDocumentDraftId },
        orderBy: [{ version: 'asc' }, { id: 'asc' }],
      });
      const draft = toNarrativeDocumentDraft(
        updatedRow as StoredNarrativeDocumentDraftRow,
        existingArtifacts as StoredNarrativeDocumentArtifactRow[],
      );

      await this.audit.record(transaction, {
        organizationId,
        actorPersonId: write.actorPersonId,
        actorSessionId: write.actorSessionId,
        action: 'tailoring.narrative_documents.updated',
        objectType: 'NarrativeDocumentDraft',
        objectId: draft.id,
        summary: `Updated ${draft.kind} narrative document draft for matrix revision ${draft.matrixRevisionId}`,
        details: {
          matrixRevisionId: draft.matrixRevisionId,
          kind: draft.kind,
          version: draft.version,
          artifactSha256: toNarrativeDocumentArtifact(
            artifactRow as StoredNarrativeDocumentArtifactRow,
          ).contentSha256,
          rendererVersion: NARRATIVE_DOCUMENT_ARTIFACT_RENDERER_VERSION,
        },
      });

      return { kind: 'UPDATED', draft } as const;
    });
  }

  async findNarrativeDocumentArtifact(
    organizationId: string,
    narrativeDocumentDraftId: string,
    version: number,
  ): Promise<NarrativeDocumentArtifactDownload | null> {
    const row = await this.prisma.narrativeDocumentArtifact.findFirst({
      where: {
        organizationId: canonicalUuid(organizationId),
        narrativeDocumentDraftId: canonicalUuid(narrativeDocumentDraftId),
        version,
      },
    });

    if (row === null) {
      return null;
    }

    // The download filename names the deliverable, so the artifact carries
    // its draft's immutable kind. The draft cannot be absent for a stored
    // artifact without database corruption; fail closed as an absence.
    const draft = await this.prisma.narrativeDocumentDraft.findFirst({
      where: {
        organizationId: canonicalUuid(organizationId),
        id: canonicalUuid(narrativeDocumentDraftId),
      },
      select: { kind: true },
    });

    if (draft === null) {
      return null;
    }

    return {
      artifact: toNarrativeDocumentArtifact(row as StoredNarrativeDocumentArtifactRow),
      kind: draft.kind as NarrativeDocumentKind,
      content: new Uint8Array(row.content),
    };
  }

  async assessmentHistory(
    organizationId: string,
    projectId: string,
    sourceRequirementId: string,
  ): Promise<TailoringAssessment[]> {
    const rows = await this.prisma.tailoringAssessment.findMany({
      where: { organizationId, projectId, sourceRequirementId },
      orderBy: [{ adjudicatedAt: 'asc' }, { id: 'asc' }],
    });

    return rows.map((row) => toTailoringAssessment(row as StoredTailoringAssessmentRow));
  }

  async statusAxisHistory(
    organizationId: string,
    query: RequirementStatusAxisHistoryQuery,
  ): Promise<RequirementStatusAxisRecord[]> {
    const rows = await this.prisma.requirementStatusAxisRecord.findMany({
      where: {
        organizationId: canonicalUuid(organizationId),
        projectId: canonicalUuid(query.projectId),
        sourceRequirementId: canonicalUuid(query.sourceRequirementId),
        axis: query.axis,
      },
      orderBy: [{ recordedAt: 'asc' }, { id: 'asc' }],
    });

    return rows.map((row) => toRequirementStatusAxis(row as StoredRequirementStatusAxisRow));
  }

  async recordStatusAxis(
    write: RequirementStatusAxisWrite,
  ): Promise<RecordRequirementStatusAxisResult> {
    const organizationId = canonicalUuid(write.organizationId);
    const request = {
      ...write.request,
      projectId: canonicalUuid(write.request.projectId),
      sourceRequirementId: canonicalUuid(write.request.sourceRequirementId),
      supersedesAxisVersionId:
        write.request.supersedesAxisVersionId === null
          ? null
          : canonicalUuid(write.request.supersedesAxisVersionId),
    };
    const lockKey = `${organizationId}:${request.projectId}:${request.sourceRequirementId}:status-axis:${request.axis}`;

    return this.prisma.$transaction(async (transaction) => {
      const [project, requirement] = await Promise.all([
        transaction.project.findFirst({
          where: { id: request.projectId, organizationId },
          select: { id: true },
        }),
        transaction.sourceRequirement.findFirst({
          where: { id: request.sourceRequirementId, organizationId },
          select: { id: true },
        }),
      ]);

      if (project === null || requirement === null) {
        return { kind: 'NOT_FOUND' } as const;
      }

      // There may be no current row on the first write, so lock the logical
      // cell rather than relying on a unique violation to serialize writers.
      await transaction.$executeRaw`
        SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))
      `;

      const current = await transaction.requirementStatusAxisRecord.findFirst({
        where: {
          organizationId,
          projectId: request.projectId,
          sourceRequirementId: request.sourceRequirementId,
          axis: request.axis,
          supersededAt: null,
        },
        select: { id: true },
      });

      if (
        (current === null && request.supersedesAxisVersionId !== null) ||
        (current !== null && request.supersedesAxisVersionId !== current.id)
      ) {
        return {
          kind: 'PREDECESSOR_CONFLICT',
          currentAxisVersionId: current?.id ?? null,
        } as const;
      }

      const now = new Date();

      if (current !== null) {
        const retired = await transaction.requirementStatusAxisRecord.updateMany({
          where: {
            id: current.id,
            organizationId,
            projectId: request.projectId,
            sourceRequirementId: request.sourceRequirementId,
            axis: request.axis,
            supersededAt: null,
          },
          data: { supersededAt: now },
        });

        if (retired.count !== 1) {
          const replacement = await transaction.requirementStatusAxisRecord.findFirst({
            where: {
              organizationId,
              projectId: request.projectId,
              sourceRequirementId: request.sourceRequirementId,
              axis: request.axis,
              supersededAt: null,
            },
            select: { id: true },
          });

          return {
            kind: 'PREDECESSOR_CONFLICT',
            currentAxisVersionId: replacement?.id ?? null,
          } as const;
        }
      }

      const created = await transaction.requirementStatusAxisRecord.create({
        data: {
          id: uuidv7(),
          organizationId,
          projectId: request.projectId,
          sourceRequirementId: request.sourceRequirementId,
          axis: request.axis,
          status: request.status,
          rationale: request.rationale,
          recordedByPersonId: write.actorPersonId,
          recordedAt: now,
          supersedesAxisVersionId: current?.id ?? null,
        },
      });
      const axis = toRequirementStatusAxis(created as StoredRequirementStatusAxisRow);

      await this.audit.record(transaction, {
        organizationId,
        actorPersonId: write.actorPersonId,
        actorSessionId: write.actorSessionId,
        action: 'tailoring.status_axes.record',
        objectType: 'RequirementStatusAxis',
        objectId: axis.id,
        summary: `Recorded ${request.axis.toLowerCase()} status for requirement ${request.sourceRequirementId}`,
        details: {
          projectId: request.projectId,
          sourceRequirementId: request.sourceRequirementId,
          axis: request.axis,
          status: request.status,
          supersedesAxisVersionId: axis.supersedesAxisVersionId,
        },
      });

      return { kind: 'RECORDED', axis } as const;
    });
  }

  async recordAssessment(
    write: TailoringAssessmentWrite,
  ): Promise<RecordTailoringAssessmentResult> {
    const organizationId = canonicalUuid(write.organizationId);
    const assessment = {
      ...write.assessment,
      // The public schema defaults this to an empty array. Preserve that
      // normalization at the storage seam too: controlled service-layer and
      // migration callers that predate T3 may construct this write directly.
      evidence: write.assessment.evidence ?? [],
      projectId: canonicalUuid(write.assessment.projectId),
      sourceRequirementId: canonicalUuid(write.assessment.sourceRequirementId),
      tailoringSchemeId:
        write.assessment.tailoringSchemeId === null
          ? null
          : canonicalUuid(write.assessment.tailoringSchemeId),
      supersedesAssessmentId:
        write.assessment.supersedesAssessmentId === null
          ? null
          : canonicalUuid(write.assessment.supersedesAssessmentId),
    };
    const cellLockKey = `${organizationId}:${assessment.projectId}:${assessment.sourceRequirementId}`;
    const schemeLockKey = `${organizationId}:${assessment.projectId}:tailoring-scheme`;

    try {
      return await this.prisma.$transaction(async (transaction) => {
        // Both sides of the matrix cell must be visible to this tenant before a
        // mutation can begin. The raw database foreign keys carry the tenant
        // too; doing the lookup here keeps the public result non-enumerating.
        const project = await transaction.project.findFirst({
          where: { id: assessment.projectId, organizationId },
          select: { id: true },
        });
        const requirement = await transaction.sourceRequirement.findFirst({
          where: { id: assessment.sourceRequirementId, organizationId },
          select: { id: true },
        });

        if (project === null || requirement === null) {
          return { kind: 'NOT_FOUND' } as const;
        }

        // Scheme activation and manual adjudication use the same project-scoped
        // lock. That makes the vocabulary observed below stable until the new
        // assessment commits, rather than allowing an activation to turn a
        // validated code historical between validation and persistence.
        if (assessment.tailoringSchemeId !== null) {
          await transaction.$executeRaw`
          SELECT pg_advisory_xact_lock(hashtextextended(${schemeLockKey}, 0))
        `;
        }

        // There is no current row to lock on a first assessment. Serialize every
        // cell through a transaction-scoped advisory lock before inspecting it,
        // so two empty-cell writes cannot turn an unrelated P2002 (for example,
        // an audit-id collision) into a misleading VERSION_CONFLICT. Hash
        // collisions can only serialize unrelated cells; they cannot merge or
        // authorize their records.
        // `pg_advisory_xact_lock` returns PostgreSQL's `void` pseudo-type. The
        // Prisma pg adapter cannot deserialize that through `$queryRaw`, but the
        // execute path deliberately discards a statement result while retaining
        // the transaction-scoped lock.
        await transaction.$executeRaw`
        SELECT pg_advisory_xact_lock(hashtextextended(${cellLockKey}, 0))
      `;

        if (assessment.evidence.length > 0) {
          // Evidence is retained across assessment history and all of it is
          // sent to the adjudication advisor. Lock the immutable requirement
          // row before counting so this path serializes with standalone and
          // assistant-disposition evidence writes.
          const lockedRequirement = await transaction.$queryRaw<{ id: string }[]>`
            SELECT "source_requirement_id" AS "id"
              FROM "source_requirements"
             WHERE "organization_id" = ${organizationId}
               AND "source_requirement_id" = ${assessment.sourceRequirementId}
             FOR UPDATE
          `;
          if (lockedRequirement.length !== 1) {
            return { kind: 'NOT_FOUND' } as const;
          }
          const evidenceCount = await transaction.tailoringEvidenceLink.count({
            where: {
              organizationId,
              projectId: assessment.projectId,
              sourceRequirementId: assessment.sourceRequirementId,
            },
          });
          if (evidenceCount + assessment.evidence.length > MAX_ADJUDICATION_CONTEXT_ITEMS) {
            return { kind: 'CONTEXT_LIMIT_EXCEEDED' } as const;
          }
        }

        const current = await transaction.tailoringAssessment.findFirst({
          where: {
            organizationId,
            projectId: assessment.projectId,
            sourceRequirementId: assessment.sourceRequirementId,
            supersededAt: null,
          },
          select: { id: true, tailoringSchemeId: true, code: true },
        });
        // The predecessor is an optimistic-concurrency token. Creating the
        // first decision requires null; every replacement must name exactly the
        // current decision. This prevents a stale browser from silently
        // superseding a newer judgement.
        if (
          (current === null && assessment.supersedesAssessmentId !== null) ||
          (current !== null && assessment.supersedesAssessmentId !== current.id)
        ) {
          return {
            kind: 'PREDECESSOR_CONFLICT',
            currentAssessmentId: current?.id ?? null,
          } as const;
        }

        // N/A gate (manual path): must name an approved applicability request.
        // The assessment id becomes the request id (server-assigned version).
        // Payload digest, tenant/project/req match, and independent approver are
        // re-checked by the DB trigger; we fail early here with actionable codes.
        let assessmentIdForCreate: string = uuidv7();
        let applicabilityRequestIdForCreate: string | null = null;
        if (assessment.applicability === 'NOT_APPLICABLE') {
          if (!assessment.applicabilityRequestId) {
            return { kind: 'NA_APPROVAL_REQUIRED' } as const;
          }
          const approvedReq = await transaction.tailoringApplicabilityRequest.findFirst({
            where: {
              id: assessment.applicabilityRequestId,
              organizationId,
              projectId: assessment.projectId,
              sourceRequirementId: assessment.sourceRequirementId,
              proposedApplicability: 'NOT_APPLICABLE',
            },
            include: { approval: true },
          });
          if (!approvedReq || !approvedReq.approval) {
            return { kind: 'NA_APPROVAL_REQUIRED' } as const;
          }
          if (approvedReq.requesterPersonId !== canonicalUuid(write.actorPersonId)) {
            return { kind: 'NA_APPROVAL_REQUIRED' } as const;
          }
          if (approvedReq.approval.approverPersonId === approvedReq.requesterPersonId) {
            return { kind: 'NA_APPROVAL_REQUIRED' } as const;
          }
          if (approvedReq.supersedesAssessmentId !== (current?.id ?? null)) {
            return {
              kind: 'PREDECESSOR_CONFLICT',
              currentAssessmentId: current?.id ?? null,
            } as const;
          }
          if (
            approvedReq.proposedTailoringSchemeId !== (assessment.tailoringSchemeId ?? null) ||
            approvedReq.proposedCode !== (assessment.code ?? null) ||
            approvedReq.proposedRationale.trim() !== (assessment.rationale ?? '').trim() ||
            approvedReq.supersedesAssessmentId !== (assessment.supersedesAssessmentId ?? null)
          ) {
            return { kind: 'NA_APPROVAL_REQUIRED' } as const;
          }
          // Digest check (must match what the request bound at creation time).
          const canonical = canonicalNotApplicablePayload({
            tailoringSchemeId: assessment.tailoringSchemeId ?? null,
            code: assessment.code ?? null,
            rationale: assessment.rationale ?? '',
            supersedesAssessmentId: assessment.supersedesAssessmentId ?? null,
          });
          const digest = createHash('sha256').update(canonical, 'utf8').digest('hex');
          if (digest !== approvedReq.payloadDigest) {
            return { kind: 'NA_APPROVAL_REQUIRED' } as const;
          }
          // Version binding: the assessment row id must be the approved request id.
          assessmentIdForCreate = approvedReq.id;
          applicabilityRequestIdForCreate = approvedReq.id;
        }

        let selectedCodeSemantics: {
          countsAsGap: boolean;
          requiresExternalAcceptance: boolean;
        } | null = null;

        if (assessment.tailoringSchemeId !== null) {
          const scheme = await transaction.tailoringScheme.findFirst({
            where: {
              id: assessment.tailoringSchemeId,
              organizationId,
              projectId: assessment.projectId,
            },
            select: { id: true, isActive: true },
          });

          // A historic pair may be retained only when it is a *code-bearing*
          // pair on the exact current assessment being superseded. A bare
          // historic scheme id is not a semantic choice and must not become a
          // loophole for a new manual assessment with no code.
          const retainsCurrentHistoricPair =
            assessment.code !== null &&
            current !== null &&
            current.tailoringSchemeId === assessment.tailoringSchemeId &&
            current.code === assessment.code;

          if (scheme === null || (!scheme.isActive && !retainsCurrentHistoricPair)) {
            return { kind: 'CODE_UNAVAILABLE' } as const;
          }

          if (assessment.code !== null) {
            const selectedCode = await transaction.tailoringCode.findFirst({
              where: {
                organizationId,
                tailoringSchemeId: assessment.tailoringSchemeId,
                codeId: assessment.code,
              },
              select: {
                countsAsGap: true,
                requiresExternalAcceptance: true,
              },
            });

            if (selectedCode === null) {
              return { kind: 'CODE_UNAVAILABLE' } as const;
            }

            selectedCodeSemantics = selectedCode;
          }
        }

        let supersededGapId: string | null = null;

        const supersededAt = new Date();

        if (current !== null) {
          // The predicate repeats the cell and current-state conditions. The
          // advisory lock handles the empty-cell case and this compare-and-set
          // remains the storage-level defence if another writer bypasses it.
          const retired = await transaction.tailoringAssessment.updateMany({
            where: {
              id: current.id,
              organizationId,
              projectId: assessment.projectId,
              sourceRequirementId: assessment.sourceRequirementId,
              supersededAt: null,
            },
            data: { supersededAt },
          });

          if (retired.count !== 1) {
            const replacement = await transaction.tailoringAssessment.findFirst({
              where: {
                organizationId,
                projectId: assessment.projectId,
                sourceRequirementId: assessment.sourceRequirementId,
                supersededAt: null,
              },
              select: { id: true },
            });

            return {
              kind: 'PREDECESSOR_CONFLICT',
              currentAssessmentId: replacement?.id ?? null,
            } as const;
          }

          // Only a successful compare-and-set may inspect or supersede the
          // predecessor's gap. Conflict paths intentionally need no optional
          // T3 table access.
          const previousGap = await transaction.gap.findFirst({
            where: {
              organizationId,
              tailoringAssessmentId: current.id,
            },
          });

          if (previousGap?.state === 'OPEN') {
            await transaction.gap.update({
              where: { id: previousGap.id },
              data: { state: 'SUPERSEDED', supersededAt },
            });
            supersededGapId = previousGap.id;
          }
        }

        const created = await transaction.tailoringAssessment.create({
          data: {
            id: assessmentIdForCreate,
            organizationId,
            projectId: assessment.projectId,
            sourceRequirementId: assessment.sourceRequirementId,
            applicability: assessment.applicability,
            tailoringSchemeId: assessment.tailoringSchemeId,
            code: assessment.code,
            rationale: assessment.rationale,
            adjudicatedByPersonId: write.actorPersonId,
            adjudicatedAt: supersededAt,
            supersedesAssessmentId: current?.id ?? null,
            applicabilityRequestId: applicabilityRequestIdForCreate,
          },
        });
        const recorded = toTailoringAssessment(created as StoredTailoringAssessmentRow);

        if (supersededGapId !== null) {
          await this.audit.record(transaction, {
            organizationId,
            actorPersonId: write.actorPersonId,
            actorSessionId: write.actorSessionId,
            action: 'tailoring.gaps.superseded',
            objectType: 'Gap',
            objectId: supersededGapId,
            summary: `Superseded gap for requirement ${assessment.sourceRequirementId}`,
            details: {
              projectId: assessment.projectId,
              sourceRequirementId: assessment.sourceRequirementId,
              supersedingAssessmentId: recorded.id,
            },
          });
        }

        for (const evidenceInput of assessment.evidence) {
          const evidence = await transaction.tailoringEvidenceLink.create({
            data: {
              id: uuidv7(),
              organizationId,
              projectId: assessment.projectId,
              sourceRequirementId: assessment.sourceRequirementId,
              tailoringAssessmentId: recorded.id,
              artifactDocumentRevisionId: evidenceInput.artifactDocumentRevisionId,
              summary: evidenceInput.summary,
              sourceLabel: evidenceInput.sourceLabel,
            },
          });
          await this.audit.record(transaction, {
            organizationId,
            actorPersonId: write.actorPersonId,
            actorSessionId: write.actorSessionId,
            action: 'tailoring.evidence.record',
            objectType: 'TailoringEvidenceLink',
            objectId: evidence.id,
            summary: `Recorded evidence for tailoring assessment ${recorded.id}`,
            details: {
              projectId: assessment.projectId,
              sourceRequirementId: assessment.sourceRequirementId,
              tailoringAssessmentId: recorded.id,
              artifactDocumentRevisionId: evidenceInput.artifactDocumentRevisionId,
            },
          });
        }

        const selectedCode = selectedCodeSemantics;

        if (selectedCode?.countsAsGap) {
          if (recorded.rationale === null) {
            throw new Error('A gap-counting assessment reached persistence without a rationale.');
          }

          const gap = await transaction.gap.create({
            data: {
              id: uuidv7(),
              organizationId,
              projectId: assessment.projectId,
              sourceRequirementId: assessment.sourceRequirementId,
              tailoringAssessmentId: recorded.id,
              condition: recorded.rationale,
              requiresExternalAcceptance: selectedCode.requiresExternalAcceptance,
              supersedesGapId: supersededGapId,
            },
          });
          await this.audit.record(transaction, {
            organizationId,
            actorPersonId: write.actorPersonId,
            actorSessionId: write.actorSessionId,
            action: 'tailoring.gaps.opened',
            objectType: 'Gap',
            objectId: gap.id,
            summary: `Opened gap for requirement ${assessment.sourceRequirementId}`,
            details: {
              projectId: assessment.projectId,
              sourceRequirementId: assessment.sourceRequirementId,
              tailoringAssessmentId: recorded.id,
              supersedesGapId: supersededGapId,
            },
          });
        }

        await this.audit.record(transaction, {
          organizationId,
          actorPersonId: write.actorPersonId,
          actorSessionId: write.actorSessionId,
          action: 'tailoring.assessments.record',
          objectType: 'TailoringAssessment',
          objectId: recorded.id,
          summary: `Recorded tailoring assessment for requirement ${assessment.sourceRequirementId}`,
          details: {
            projectId: assessment.projectId,
            sourceRequirementId: assessment.sourceRequirementId,
            supersedesAssessmentId: recorded.supersedesAssessmentId,
            applicability: recorded.applicability,
            applicabilityRequestId: recorded.applicabilityRequestId,
          },
        });

        return { kind: 'RECORDED', assessment: recorded } as const;
      });
    } catch (error) {
      // The evidence trigger is the final authority, including a transition
      // that races a browser selection. Translate only that known rejection
      // so it remains a safe, actionable 4xx rather than a generic 500.
      if (isEvidenceArtifactEligibilityViolation(error)) {
        return { kind: 'EVIDENCE_UNAVAILABLE' } as const;
      }

      throw error;
    }
  }

  async findTailoringCode(
    organizationId: string,
    projectId: string,
    tailoringSchemeId: string,
    codeId: string,
  ): Promise<TailoringCodeDefinition | null> {
    const canonicalOrganizationId = canonicalUuid(organizationId);
    const canonicalProjectId = canonicalUuid(projectId);
    const canonicalSchemeId = canonicalUuid(tailoringSchemeId);

    const [project, scheme] = await Promise.all([
      this.prisma.project.findFirst({
        where: { id: canonicalProjectId, organizationId: canonicalOrganizationId },
        select: { id: true },
      }),
      this.prisma.tailoringScheme.findFirst({
        where: {
          id: canonicalSchemeId,
          organizationId: canonicalOrganizationId,
          projectId: canonicalProjectId,
        },
        select: { id: true },
      }),
    ]);

    if (project === null || scheme === null) {
      return null;
    }

    const code = await this.prisma.tailoringCode.findFirst({
      where: {
        organizationId: canonicalOrganizationId,
        tailoringSchemeId: canonicalSchemeId,
        codeId,
      },
    });

    return code === null ? null : toTailoringCodeDefinition(code as StoredTailoringCodeRow);
  }

  async listTailoringSchemes(
    organizationId: string,
    projectId: string,
  ): Promise<TailoringSchemeAdministration[]> {
    const canonicalOrganizationId = canonicalUuid(organizationId);
    const canonicalProjectId = canonicalUuid(projectId);
    const project = await this.prisma.project.findFirst({
      where: { id: canonicalProjectId, organizationId: canonicalOrganizationId },
      select: { id: true },
    });

    if (project === null) {
      return [];
    }

    const schemes = await this.prisma.tailoringScheme.findMany({
      where: { organizationId: canonicalOrganizationId, projectId: canonicalProjectId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const schemeIds = schemes.map((scheme) => scheme.id);
    const codes =
      schemeIds.length === 0
        ? []
        : await this.prisma.tailoringCode.findMany({
            where: {
              organizationId: canonicalOrganizationId,
              tailoringSchemeId: { in: schemeIds },
            },
            orderBy: [{ codeId: 'asc' }, { id: 'asc' }],
          });
    const codesByScheme = new Map<string, StoredTailoringCodeRow[]>();

    for (const code of codes) {
      const existing = codesByScheme.get(code.tailoringSchemeId) ?? [];
      existing.push(code as StoredTailoringCodeRow);
      codesByScheme.set(code.tailoringSchemeId, existing);
    }

    return schemes.map((scheme) =>
      toTailoringSchemeAdministration(
        scheme as StoredTailoringSchemeRow,
        codesByScheme.get(scheme.id) ?? [],
      ),
    );
  }

  async createTailoringScheme(
    write: TailoringSchemeWrite,
  ): Promise<TailoringSchemeAdministration | null> {
    const organizationId = canonicalUuid(write.organizationId);
    const request = {
      ...write.request,
      projectId: canonicalUuid(write.request.projectId),
    };
    const lockKey = `${organizationId}:${request.projectId}:tailoring-scheme`;

    return this.prisma.$transaction(async (transaction) => {
      const project = await transaction.project.findFirst({
        where: { id: request.projectId, organizationId },
        select: { id: true },
      });

      if (project === null) {
        return null;
      }

      await transaction.$executeRaw`
        SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))
      `;

      const previousActive = request.activate
        ? await transaction.tailoringScheme.findFirst({
            where: { organizationId, projectId: request.projectId, isActive: true },
            select: { id: true },
          })
        : null;

      if (previousActive !== null) {
        await transaction.tailoringScheme.update({
          where: { id: previousActive.id },
          data: { isActive: false },
        });
      }

      const created = await transaction.tailoringScheme.create({
        data: {
          id: uuidv7(),
          organizationId,
          projectId: request.projectId,
          name: request.name,
          description: request.description,
          isActive: request.activate,
        },
      });
      const codes = request.codes.map((code) => ({
        id: uuidv7(),
        organizationId,
        tailoringSchemeId: created.id,
        codeId: code.id,
        label: code.label,
        definition: code.definition,
        requiresRationale: code.requiresRationale,
        requiresEvidence: code.requiresEvidence,
        countsAsGap: code.countsAsGap,
        requiresExternalAcceptance: code.requiresExternalAcceptance,
        isTerminal: code.isTerminal,
      }));

      await transaction.tailoringCode.createMany({ data: codes });

      await this.audit.record(transaction, {
        organizationId,
        actorPersonId: write.actorPersonId,
        actorSessionId: write.actorSessionId,
        action: 'tailoring.schemes.created',
        objectType: 'TailoringScheme',
        objectId: created.id,
        summary: `Created tailoring scheme ${request.name}`,
        details: {
          projectId: request.projectId,
          codeCount: codes.length,
          activated: request.activate,
        },
      });

      if (request.activate) {
        await this.audit.record(transaction, {
          organizationId,
          actorPersonId: write.actorPersonId,
          actorSessionId: write.actorSessionId,
          action: 'tailoring.schemes.activated',
          objectType: 'TailoringScheme',
          objectId: created.id,
          summary: `Activated tailoring scheme ${request.name}`,
          details: {
            projectId: request.projectId,
            previousActiveTailoringSchemeId: previousActive?.id ?? null,
          },
        });
      }

      return toTailoringSchemeAdministration(created as StoredTailoringSchemeRow, codes);
    });
  }

  async activateTailoringScheme(
    write: TailoringSchemeActivationWrite,
  ): Promise<ActivateTailoringSchemeResult> {
    const organizationId = canonicalUuid(write.organizationId);
    const projectId = canonicalUuid(write.projectId);
    const tailoringSchemeId = canonicalUuid(write.tailoringSchemeId);
    const lockKey = `${organizationId}:${projectId}:tailoring-scheme`;

    return this.prisma.$transaction(async (transaction) => {
      const project = await transaction.project.findFirst({
        where: { id: projectId, organizationId },
        select: { id: true },
      });

      if (project === null) {
        return { kind: 'NOT_FOUND' } as const;
      }

      await transaction.$executeRaw`
        SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))
      `;

      const scheme = await transaction.tailoringScheme.findFirst({
        where: { id: tailoringSchemeId, organizationId, projectId },
      });

      if (scheme === null) {
        return { kind: 'NOT_FOUND' } as const;
      }

      let activeScheme = scheme;

      if (!scheme.isActive) {
        const previousActive = await transaction.tailoringScheme.findFirst({
          where: { organizationId, projectId, isActive: true },
          select: { id: true },
        });

        if (previousActive !== null) {
          await transaction.tailoringScheme.update({
            where: { id: previousActive.id },
            data: { isActive: false },
          });
        }

        activeScheme = await transaction.tailoringScheme.update({
          where: { id: scheme.id },
          data: { isActive: true },
        });
        await this.audit.record(transaction, {
          organizationId,
          actorPersonId: write.actorPersonId,
          actorSessionId: write.actorSessionId,
          action: 'tailoring.schemes.activated',
          objectType: 'TailoringScheme',
          objectId: scheme.id,
          summary: `Activated tailoring scheme ${scheme.name}`,
          details: {
            projectId,
            previousActiveTailoringSchemeId: previousActive?.id ?? null,
          },
        });
      }

      const codes = await transaction.tailoringCode.findMany({
        where: { organizationId, tailoringSchemeId: scheme.id },
        orderBy: [{ codeId: 'asc' }, { id: 'asc' }],
      });
      return {
        kind: 'ACTIVATED',
        scheme: toTailoringSchemeAdministration(
          activeScheme as StoredTailoringSchemeRow,
          codes as StoredTailoringCodeRow[],
        ),
      } as const;
    });
  }

  async recordProjectScopeClaim(write: ProjectScopeClaimWrite): Promise<ProjectScopeClaim | null> {
    const organizationId = canonicalUuid(write.organizationId);
    const request = {
      ...write.request,
      projectId: canonicalUuid(write.request.projectId),
      sourceRequirementId:
        write.request.sourceRequirementId === null
          ? null
          : canonicalUuid(write.request.sourceRequirementId),
    };

    return this.prisma.$transaction(async (transaction) => {
      const [project, requirement] = await Promise.all([
        transaction.project.findFirst({
          where: { id: request.projectId, organizationId },
          select: { id: true },
        }),
        request.sourceRequirementId === null
          ? Promise.resolve({ id: null })
          : transaction.sourceRequirement.findFirst({
              where: { id: request.sourceRequirementId, organizationId },
              select: { id: true },
            }),
      ]);

      if (project === null || requirement === null) {
        return null;
      }

      const claim = await transaction.projectScopeClaim.create({
        data: {
          id: uuidv7(),
          organizationId,
          projectId: request.projectId,
          sourceRequirementId: request.sourceRequirementId,
          statement: request.statement,
          sourceLabel: request.sourceLabel,
        },
      });
      const recorded = ProjectScopeClaimSchema.parse({
        id: claim.id,
        projectId: claim.projectId,
        sourceRequirementId: claim.sourceRequirementId,
        statement: claim.statement,
        sourceLabel: claim.sourceLabel,
      });

      await this.audit.record(transaction, {
        organizationId,
        actorPersonId: write.actorPersonId,
        actorSessionId: write.actorSessionId,
        action: 'tailoring.scope_claims.recorded',
        objectType: 'ProjectScopeClaim',
        objectId: recorded.id,
        summary: `Recorded scope claim for project ${recorded.projectId}`,
        details: {
          projectId: recorded.projectId,
          sourceRequirementId: recorded.sourceRequirementId,
        },
      });

      return recorded;
    });
  }

  async listEvidenceArtifacts(organizationId: string): Promise<TailoringEvidenceArtifact[]> {
    const rows = await this.prisma.documentRevision.findMany({
      where: {
        organizationId: canonicalUuid(organizationId),
        ...EVIDENCE_ARTIFACT_ELIGIBILITY,
      },
      include: { document: true },
      orderBy: [{ document: { documentNumber: 'asc' } }, { revisionLabel: 'asc' }, { id: 'asc' }],
    });

    return rows.map((row) =>
      toEvidenceArtifact({
        id: row.id,
        revisionLabel: row.revisionLabel,
        contentHashAlgorithm: row.contentHashAlgorithm,
        contentHashDigest: row.contentHashDigest,
        document: {
          documentNumber: row.document.documentNumber,
          title: row.document.title,
        },
      }),
    );
  }

  async recordEvidence(write: TailoringEvidenceWrite): Promise<RecordTailoringEvidenceResult> {
    const organizationId = canonicalUuid(write.organizationId);
    const tailoringAssessmentId = canonicalUuid(write.tailoringAssessmentId);
    const artifactDocumentRevisionId = canonicalUuid(write.request.artifactDocumentRevisionId);

    return this.prisma.$transaction(async (transaction) => {
      const [assessment, artifact] = await Promise.all([
        transaction.tailoringAssessment.findFirst({
          where: { id: tailoringAssessmentId, organizationId },
          select: { id: true, projectId: true, sourceRequirementId: true },
        }),
        transaction.documentRevision.findFirst({
          where: {
            id: artifactDocumentRevisionId,
            organizationId,
            ...EVIDENCE_ARTIFACT_ELIGIBILITY,
          },
          select: { id: true },
        }),
      ]);

      if (assessment === null || artifact === null) {
        return { kind: 'NOT_FOUND' } as const;
      }

      // Serialize all evidence additions for this requirement before counting
      // the summaries that an adjudication advisor will receive. Locking the
      // assessment would leave concurrent writes through different historical
      // assessments able to both observe 100 and commit 101.
      const lockedRequirement = await transaction.$queryRaw<{ id: string }[]>`
        SELECT "source_requirement_id" AS "id"
          FROM "source_requirements"
         WHERE "organization_id" = ${organizationId}
           AND "source_requirement_id" = ${assessment.sourceRequirementId}
         FOR UPDATE
      `;
      if (lockedRequirement.length !== 1) {
        return { kind: 'NOT_FOUND' } as const;
      }
      const evidenceCount = await transaction.tailoringEvidenceLink.count({
        where: {
          organizationId,
          projectId: assessment.projectId,
          sourceRequirementId: assessment.sourceRequirementId,
        },
      });
      if (evidenceCount >= MAX_ADJUDICATION_CONTEXT_ITEMS) {
        return { kind: 'CONTEXT_LIMIT_EXCEEDED' } as const;
      }

      const evidence = await transaction.tailoringEvidenceLink.create({
        data: {
          id: uuidv7(),
          organizationId,
          projectId: assessment.projectId,
          sourceRequirementId: assessment.sourceRequirementId,
          tailoringAssessmentId: assessment.id,
          artifactDocumentRevisionId,
          summary: write.request.summary,
          sourceLabel: write.request.sourceLabel,
        },
      });
      const recorded = toEvidenceSummary(evidence as StoredEvidenceRow);

      await this.audit.record(transaction, {
        organizationId,
        actorPersonId: write.actorPersonId,
        actorSessionId: write.actorSessionId,
        action: 'tailoring.evidence.recorded',
        objectType: 'TailoringEvidenceLink',
        objectId: recorded.id,
        summary: `Recorded evidence for tailoring assessment ${assessment.id}`,
        details: {
          projectId: assessment.projectId,
          sourceRequirementId: assessment.sourceRequirementId,
          tailoringAssessmentId: assessment.id,
          artifactDocumentRevisionId,
        },
      });

      return { kind: 'RECORDED', evidence: recorded } as const;
    });
  }

  async listGaps(organizationId: string, projectId: string): Promise<Gap[]> {
    const canonicalOrganizationId = canonicalUuid(organizationId);
    const canonicalProjectId = canonicalUuid(projectId);
    const project = await this.prisma.project.findFirst({
      where: { id: canonicalProjectId, organizationId: canonicalOrganizationId },
      select: { id: true },
    });

    if (project === null) {
      return [];
    }

    const gaps = await this.prisma.gap.findMany({
      where: { organizationId: canonicalOrganizationId, projectId: canonicalProjectId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const gapIds = gaps.map((gap) => gap.id);
    const links =
      gapIds.length === 0
        ? []
        : await this.prisma.gapWorkItem.findMany({
            where: { organizationId: canonicalOrganizationId, gapId: { in: gapIds } },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          });
    const linksByGap = new Map<string, StoredGapWorkItemRow[]>();

    for (const link of links) {
      const existing = linksByGap.get(link.gapId) ?? [];
      existing.push(link as StoredGapWorkItemRow);
      linksByGap.set(link.gapId, existing);
    }

    return gaps.map((gap) => toGap(gap as StoredGapRow, linksByGap.get(gap.id) ?? []));
  }

  async linkGapWorkItem(write: GapWorkItemWrite): Promise<LinkGapWorkItemResult> {
    const organizationId = canonicalUuid(write.organizationId);
    const gapId = canonicalUuid(write.gapId);
    const projectId = canonicalUuid(write.request.projectId);
    const workItemId = canonicalUuid(write.request.workItemId);

    try {
      return await this.prisma.$transaction(async (transaction) => {
        // Serialize all public gap mutations on the parent row. The database
        // trigger repeats this lock for direct writers; taking it before the
        // idempotency probe means a duplicate request re-reads the first link
        // instead of leaking a unique-key race as a server error.
        await transaction.$executeRaw`
        SELECT 1
          FROM "gaps"
         WHERE "organization_id" = ${organizationId}
           AND "gap_id" = ${gapId}
         FOR UPDATE
      `;

        const [gap, workItem] = await Promise.all([
          transaction.gap.findFirst({
            where: { id: gapId, organizationId, projectId },
            select: { id: true, state: true },
          }),
          transaction.workItem.findFirst({
            where: { id: workItemId, organizationId, projectId },
            select: { id: true, state: true },
          }),
        ]);

        if (gap === null || workItem === null) {
          return { kind: 'NOT_FOUND' } as const;
        }

        if (gap.state !== 'OPEN') {
          return { kind: 'NOT_LINKABLE', reason: 'GAP_NOT_OPEN' } as const;
        }

        // A closure-action link is immutable. A cancelled work item is terminal
        // without establishing closure, so allowing it to become a link would
        // create a gap that can never close. The database trigger repeats this
        // check under a work-item row lock for direct writers and races.
        if (workItem.state === 'CANCELLED') {
          return { kind: 'NOT_LINKABLE', reason: 'WORK_ITEM_CANCELLED' } as const;
        }

        const existing = await transaction.gapWorkItem.findFirst({
          where: {
            organizationId,
            gapId,
            workItemId,
            linkType: write.request.linkType,
          },
        });

        if (existing !== null) {
          return { kind: 'LINKED', link: toGapWorkItem(existing as StoredGapWorkItemRow) } as const;
        }

        const link = await transaction.gapWorkItem.create({
          data: {
            id: uuidv7(),
            organizationId,
            projectId,
            gapId,
            workItemId,
            linkType: write.request.linkType,
          },
        });
        const recorded = toGapWorkItem(link as StoredGapWorkItemRow);

        await this.audit.record(transaction, {
          organizationId,
          actorPersonId: write.actorPersonId,
          actorSessionId: write.actorSessionId,
          action: 'tailoring.gaps.closure_action_linked',
          objectType: 'GapWorkItem',
          objectId: recorded.id,
          summary: `Linked closure action ${recorded.workItemId} to gap ${recorded.gapId}`,
          details: {
            projectId,
            gapId,
            workItemId,
            linkType: recorded.linkType,
          },
        });

        return { kind: 'LINKED', link: recorded } as const;
      });
    } catch (error) {
      // The row-locking database trigger resolves a cancellation/link race
      // after this store's optimistic state read. Keep that final rejection on
      // the same typed 409 boundary as a work item already observed cancelled.
      if (isCancelledClosureActionLinkViolation(error)) {
        return { kind: 'NOT_LINKABLE', reason: 'WORK_ITEM_CANCELLED' } as const;
      }

      throw error;
    }
  }

  async closeGap(write: GapCloseWrite): Promise<CloseGapResult> {
    const organizationId = canonicalUuid(write.organizationId);
    const gapId = canonicalUuid(write.gapId);

    return this.prisma.$transaction(async (transaction) => {
      // A close must observe the same serialized gap state as a concurrent
      // close or closure-action link. Without this row lock, the losing close
      // reaches the immutable-state trigger and becomes an avoidable 500.
      await transaction.$executeRaw`
        SELECT 1
          FROM "gaps"
         WHERE "organization_id" = ${organizationId}
           AND "gap_id" = ${gapId}
         FOR UPDATE
      `;

      const gap = await transaction.gap.findFirst({
        where: { id: gapId, organizationId },
      });

      if (gap === null) {
        return { kind: 'NOT_FOUND' } as const;
      }

      if (
        gap.state !== 'OPEN' ||
        (gap.requiresExternalAcceptance &&
          (write.request.externalAcceptanceReference === null ||
            write.request.externalAcceptedAt === null))
      ) {
        return { kind: 'NOT_CLOSABLE' } as const;
      }

      const links = await transaction.gapWorkItem.findMany({
        where: { organizationId, gapId, linkType: 'CLOSURE_ACTION' },
      });

      if (links.length === 0) {
        return { kind: 'NOT_CLOSABLE' } as const;
      }

      const workItems = await transaction.workItem.findMany({
        where: {
          organizationId,
          projectId: gap.projectId,
          id: { in: links.map((link) => link.workItemId) },
        },
        select: { id: true, state: true },
      });
      const workItemStateById = new Map(workItems.map((workItem) => [workItem.id, workItem.state]));

      if (links.some((link) => workItemStateById.get(link.workItemId) !== 'CLOSED')) {
        return { kind: 'NOT_CLOSABLE' } as const;
      }

      const closedAt = new Date();
      const updated = await transaction.gap.update({
        where: { id: gap.id },
        data: {
          state: 'CLOSED',
          closedAt,
          closedByPersonId: write.actorPersonId,
          closureRationale: write.request.closureRationale,
          externalAcceptanceReference: write.request.externalAcceptanceReference,
          externalAcceptedAt:
            write.request.externalAcceptedAt === null
              ? null
              : new Date(write.request.externalAcceptedAt),
        },
      });

      await this.audit.record(transaction, {
        organizationId,
        actorPersonId: write.actorPersonId,
        actorSessionId: write.actorSessionId,
        action: 'tailoring.gaps.closed',
        objectType: 'Gap',
        objectId: updated.id,
        summary: `Closed gap for requirement ${updated.sourceRequirementId}`,
        details: {
          projectId: updated.projectId,
          sourceRequirementId: updated.sourceRequirementId,
          closureActionIds: links.map((link) => link.workItemId),
          externalAcceptanceReference: write.request.externalAcceptanceReference,
        },
      });

      return {
        kind: 'CLOSED',
        gap: toGap(updated as StoredGapRow, links as StoredGapWorkItemRow[]),
      } as const;
    });
  }

  async createApplicabilityRequest(write: {
    organizationId: string;
    actorPersonId: string;
    actorSessionId: string | null;
    request: TailoringApplicabilityRequestInput;
    payloadDigest: string;
  }): Promise<
    | { kind: 'CREATED'; request: TailoringApplicabilityRequest }
    | { kind: 'NOT_FOUND' }
    | { kind: 'PREDECESSOR_CONFLICT'; currentAssessmentId: string | null }
    | { kind: 'CODE_UNAVAILABLE' }
  > {
    const organizationId = canonicalUuid(write.organizationId);
    const projectId = canonicalUuid(write.request.projectId);
    const sourceRequirementId = canonicalUuid(write.request.sourceRequirementId);
    const schemeId =
      write.request.tailoringSchemeId === null || write.request.tailoringSchemeId === undefined
        ? null
        : canonicalUuid(write.request.tailoringSchemeId);
    const code = write.request.code ?? null;
    const rationale = write.request.rationale.trim();
    const supersedesAssessmentId =
      write.request.supersedesAssessmentId === null ||
      write.request.supersedesAssessmentId === undefined
        ? null
        : canonicalUuid(write.request.supersedesAssessmentId);

    const cellLockKey = `${organizationId}:${projectId}:${sourceRequirementId}`;

    return this.prisma.$transaction(async (transaction) => {
      // Serialize the cell so predecessor binding cannot race a concurrent write.
      await transaction.$executeRaw`
        SELECT pg_advisory_xact_lock(hashtextextended(${cellLockKey}, 0))
      `;

      const project = await transaction.project.findFirst({
        where: { id: projectId, organizationId },
        select: { id: true },
      });
      const requirement = await transaction.sourceRequirement.findFirst({
        where: { id: sourceRequirementId, organizationId },
        select: { id: true },
      });
      if (project === null || requirement === null) {
        return { kind: 'NOT_FOUND' } as const;
      }

      const current = await transaction.tailoringAssessment.findFirst({
        where: {
          organizationId,
          projectId,
          sourceRequirementId,
          supersededAt: null,
        },
        select: { id: true },
      });
      if (
        (current === null && supersedesAssessmentId !== null) ||
        (current !== null && supersedesAssessmentId !== current.id)
      ) {
        return {
          kind: 'PREDECESSOR_CONFLICT',
          currentAssessmentId: current?.id ?? null,
        } as const;
      }

      if (schemeId !== null) {
        const scheme = await transaction.tailoringScheme.findFirst({
          where: { id: schemeId, organizationId, projectId },
          select: { id: true, isActive: true },
        });
        if (scheme === null || !scheme.isActive) {
          return { kind: 'CODE_UNAVAILABLE' } as const;
        }
        if (code !== null) {
          const selectedCode = await transaction.tailoringCode.findFirst({
            where: {
              organizationId,
              tailoringSchemeId: schemeId,
              codeId: code,
            },
            select: { requiresRationale: true, requiresEvidence: true },
          });
          if (selectedCode === null) {
            return { kind: 'CODE_UNAVAILABLE' } as const;
          }
          if (selectedCode.requiresRationale && rationale.length === 0) {
            return { kind: 'CODE_UNAVAILABLE' } as const;
          }
        }
      } else if (code !== null) {
        return { kind: 'CODE_UNAVAILABLE' } as const;
      }

      const expectedDigest = createHash('sha256')
        .update(
          canonicalNotApplicablePayload({
            tailoringSchemeId: schemeId,
            code,
            rationale,
            supersedesAssessmentId,
          }),
          'utf8',
        )
        .digest('hex');
      if (expectedDigest !== write.payloadDigest) {
        throw new Error(
          'Applicability request payload digest does not match the canonical payload.',
        );
      }

      const created = await transaction.tailoringApplicabilityRequest.create({
        data: {
          id: uuidv7(),
          organizationId,
          projectId,
          sourceRequirementId,
          proposedApplicability: 'NOT_APPLICABLE',
          proposedTailoringSchemeId: schemeId,
          proposedCode: code,
          proposedRationale: rationale,
          supersedesAssessmentId,
          payloadDigest: write.payloadDigest,
          requesterPersonId: write.actorPersonId,
          requesterSessionId: write.actorSessionId,
        },
      });

      await this.audit.record(transaction, {
        organizationId,
        actorPersonId: write.actorPersonId,
        actorSessionId: write.actorSessionId,
        action: 'tailoring.applicability.request',
        objectType: 'TailoringApplicabilityRequest',
        objectId: created.id,
        summary: `Requested NOT_APPLICABLE for requirement ${sourceRequirementId}`,
        details: {
          projectId,
          sourceRequirementId,
          proposedTailoringSchemeId: schemeId,
          proposedCode: code,
          supersedesAssessmentId,
          payloadDigest: write.payloadDigest,
        },
      });

      return {
        kind: 'CREATED',
        request: toApplicabilityRequest(created),
      } as const;
    });
  }

  async approveApplicabilityRequest(write: {
    organizationId: string;
    actorPersonId: string;
    actorSessionId: string | null;
    requestId: string;
  }): Promise<
    | { kind: 'APPROVED'; approval: TailoringApplicabilityApproval }
    | { kind: 'NOT_FOUND' }
    | { kind: 'SELF_APPROVAL' }
    | { kind: 'ALREADY_APPROVED' }
    | { kind: 'APPROVER_INELIGIBLE' }
  > {
    const organizationId = canonicalUuid(write.organizationId);
    const requestId = canonicalUuid(write.requestId);
    const actorPersonId = canonicalUuid(write.actorPersonId);

    return this.prisma.$transaction(async (transaction) => {
      const req = await transaction.tailoringApplicabilityRequest.findFirst({
        where: { id: requestId, organizationId },
        select: { id: true, requesterPersonId: true },
      });
      if (req === null) {
        return { kind: 'NOT_FOUND' } as const;
      }
      if (req.requesterPersonId === actorPersonId) {
        return { kind: 'SELF_APPROVAL' } as const;
      }

      const existing = await transaction.tailoringApplicabilityApproval.findFirst({
        where: { organizationId, requestId },
        select: {
          id: true,
          organizationId: true,
          requestId: true,
          approverPersonId: true,
          approverSessionId: true,
          approvedAt: true,
        },
      });
      if (existing !== null) {
        return {
          kind: 'ALREADY_APPROVED',
          // Existing approval is intentionally not returned as success; service maps this.
        } as const;
      }

      const approver = await transaction.person.findFirst({
        where: { id: actorPersonId, organizationId, status: 'ACTIVE' },
        select: { id: true },
      });
      if (approver === null) {
        return { kind: 'APPROVER_INELIGIBLE' } as const;
      }

      const qeRole = await transaction.roleAssignment.findFirst({
        where: {
          organizationId,
          personId: actorPersonId,
          role: { key: 'QUALITY_ENGINEER', active: true },
        },
        select: { id: true },
      });
      if (qeRole === null) {
        return { kind: 'APPROVER_INELIGIBLE' } as const;
      }

      if (write.actorSessionId !== null) {
        const session = await transaction.authSession.findFirst({
          where: {
            id: canonicalUuid(write.actorSessionId),
            organizationId,
            personId: actorPersonId,
            revokedAt: null,
            expiresAt: { gt: new Date() },
          },
          select: { id: true },
        });
        if (session === null) {
          return { kind: 'APPROVER_INELIGIBLE' } as const;
        }
      }

      try {
        const created = await transaction.tailoringApplicabilityApproval.create({
          data: {
            id: uuidv7(),
            organizationId,
            requestId,
            approverPersonId: actorPersonId,
            approverSessionId: write.actorSessionId,
          },
        });

        await this.audit.record(transaction, {
          organizationId,
          actorPersonId: write.actorPersonId,
          actorSessionId: write.actorSessionId,
          action: 'tailoring.applicability.approve',
          objectType: 'TailoringApplicabilityApproval',
          objectId: created.id,
          summary: `Approved NOT_APPLICABLE request ${requestId}`,
          details: { requestId },
        });

        return {
          kind: 'APPROVED',
          approval: {
            id: created.id,
            organizationId: created.organizationId,
            requestId: created.requestId,
            approverPersonId: created.approverPersonId,
            approverSessionId: created.approverSessionId,
            approvedAt: created.approvedAt.toISOString(),
          },
        } as const;
      } catch (error) {
        // Concurrent duplicate approval: unique (org, request) → ALREADY_APPROVED.
        if (isUniqueViolation(error)) {
          return { kind: 'ALREADY_APPROVED' } as const;
        }
        throw error;
      }
    });
  }

  async findApprovedApplicabilityRequest(
    organizationId: string,
    projectId: string,
    sourceRequirementId: string,
    requestId: string,
  ): Promise<{
    request: TailoringApplicabilityRequest;
    approval: TailoringApplicabilityApproval;
  } | null> {
    const org = canonicalUuid(organizationId);
    const proj = canonicalUuid(projectId);
    const reqId = canonicalUuid(requestId);
    const src = canonicalUuid(sourceRequirementId);

    const row = await this.prisma.tailoringApplicabilityRequest.findFirst({
      where: {
        id: reqId,
        organizationId: org,
        projectId: proj,
        sourceRequirementId: src,
      },
      include: { approval: true },
    });
    if (!row || !row.approval) {
      return null;
    }
    return {
      request: toApplicabilityRequest(row),
      approval: {
        id: row.approval.id,
        organizationId: row.approval.organizationId,
        requestId: row.approval.requestId,
        approverPersonId: row.approval.approverPersonId,
        approverSessionId: row.approval.approverSessionId,
        approvedAt: row.approval.approvedAt.toISOString(),
      },
    };
  }
}
