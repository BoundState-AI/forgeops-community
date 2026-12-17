// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import {
  ActionRecordSchema,
  ActionRecordConfirmationLinkSchema,
  AdjudicationAdvisorRunSummarySchema,
  AdjudicationAdvisorProposalInputSchema,
  AdjudicationSessionSchema,
  AdjudicationSessionRequirementSchema,
  AdjudicationSessionCandidateSchema,
  AdjudicationSessionListItemSchema,
  AdjudicationSessionDetailSchema,
  AdjudicationFreezeArtifactSchema,
  AdjudicationFreezePreviewSchema,
  AdjudicationFreezeSchema,
  AdjudicationStalenessFlagSchema,
  AdjudicationStalenessResolutionSchema,
  AdvisorTurnSchema,
  ContractDispositionJudgmentSchema,
  CurrentRequirementJudgmentsSchema,
  EngagementPackRevisionSchema,
  EngagementPackRevisionConfigurationSchema,
  ExecutionReadinessJudgmentSchema,
  MAX_ADJUDICATION_CONTEXT_ITEMS,
  RequirementLocatorSchema,
  ResponsibilityAuthorityJudgmentSchema,
  SessionClaimSchema,
  SourceRequirementSchema,
  TailoringAssessmentSchema,
  TailoringCodeDefinitionSchema,
  TailoringEvidenceSummarySchema,
  TailoringSchemeSchema,
  WorkPackageSchema,
  type ActionRecord,
  type AdjudicationAdvisorRunFailure,
  type AdjudicationAdvisorProposalInput,
  type AdjudicationAdvisorRunSummary,
  type AdjudicationSession,
  type AdjudicationSessionCandidate,
  type AdjudicationSessionCandidateQuery,
  type AdjudicationSessionCreateRequest,
  type AdjudicationSessionDetail,
  type AdjudicationSessionListItem,
  type AdjudicationSessionListQuery,
  type AdjudicationSessionRequirement,
  type AdjudicationFreeze,
  type AdjudicationFreezeArtifact,
  type AdjudicationFreezeGateFailure,
  type AdjudicationFreezePreview,
  type AdjudicationStalenessFlag,
  type AdjudicationStalenessListQuery,
  type AdjudicationStalenessResolveRequest,
  type AdjudicationStalenessResolution,
  type AdvisorTurn,
  type EngagementPackRevision,
  type RequirementJudgment,
  type SessionClaim,
  type SessionClaimCreateRequest,
  type SessionClaimSupersedeRequest,
  type TailoringScheme,
  type WorkPackage,
} from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import { AuditService } from '../audit/audit.service';
import { type Prisma, PrismaService } from '../infrastructure/database/prisma.service';
import {
  type AdjudicationActionConfirmationResult,
  type AdjudicationActionConfirmationWrite,
  type AdjudicationAdvisorContextLoad,
  type AdjudicationAnswerAndRunCreate,
  type AdjudicationAnswerRunResult,
  type AdjudicationClaimResult,
  type AdjudicationFailureWrite,
  type AdjudicationJudgmentResult,
  type AdjudicationJudgmentWrite,
  type AdjudicationProposalWrite,
  type AdjudicationQuestionRunResult,
  type AdjudicationQuestionWrite,
  type AdjudicationRunCreate,
  type AdjudicationSessionCreateResult,
  type AdjudicationStalenessResolutionResult,
  type AdjudicationPhase2Store,
  type AdjudicationFreezeResult,
} from './adjudication.store';

type Row = Record<string, unknown>;

type FreezeContext = {
  session: Row;
  membership: readonly Row[];
  claims: readonly Row[];
  judgments: readonly Row[];
  workPackages: readonly Row[];
  actions: readonly Row[];
  dependencies: readonly Row[];
  flags: readonly Row[];
  resolutions: readonly Row[];
};

// A reservation is committed before model I/O. If the process disappears
// before a terminal turn/failure is written, this lease makes the reservation
// recoverable without allowing a normal in-flight call to be reclaimed early.
const ADJUDICATION_ADVISOR_RUN_LEASE_MS = 15 * 60 * 1000;
const ABANDONED_ADVISOR_RUN_MESSAGE =
  'The adjudication advisor run lease expired before completion and was recovered for retry.';

function asRow(value: unknown): Row {
  return value as Row;
}

function asRows(value: readonly unknown[]): readonly Row[] {
  return value.map(asRow);
}

function iso(value: unknown): string {
  if (!(value instanceof Date)) {
    throw new Error('The database returned an invalid timestamp.');
  }

  return value.toISOString();
}

function nullableIso(value: unknown): string | null {
  return value === null || value === undefined ? null : iso(value);
}

/**
 * `AdjudicationSession` itself is intentionally immutable after creation.
 * List recency therefore comes from the immutable child fact which was most
 * recently made durable, rather than from a misleading mutable session row.
 */
function latestTimestamp(current: Date, candidate: Date | null | undefined): Date {
  return candidate !== null && candidate !== undefined && candidate.getTime() > current.getTime()
    ? candidate
    : current;
}

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

/**
 * The database repeats this digest check in its insert trigger. Keep the
 * selector order explicit so a membership row cannot be rebound to another
 * project/session/source tuple by a raw writer.
 */
function sessionRequirementBaselineSha256(input: {
  organizationId: string;
  projectId: string;
  adjudicationSessionId: string;
  ordinal: number;
  requirementSetId: string;
  sourceDocumentRevisionId: string;
  sourceRequirementId: string;
  engagementPackRevisionId: string;
}): string {
  return sha256(
    [
      input.organizationId,
      input.projectId,
      input.adjudicationSessionId,
      String(input.ordinal),
      input.requirementSetId,
      input.sourceDocumentRevisionId,
      input.sourceRequirementId,
      input.engagementPackRevisionId,
    ].join('|'),
  );
}

function asJson(value: unknown): Prisma.InputJsonValue {
  return value as Prisma.InputJsonValue;
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(',')}]`;
  }
  if (value !== null && typeof value === 'object') {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => Buffer.from(left, 'utf8').compare(Buffer.from(right, 'utf8')))
      .map(([key, child]) => `${JSON.stringify(key)}:${canonicalJson(child)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

function bytes(value: unknown): Buffer {
  if (Buffer.isBuffer(value)) {
    return value;
  }
  if (value instanceof Uint8Array) {
    return Buffer.from(value);
  }
  throw new Error('The database returned invalid immutable artifact bytes.');
}

function mapFreezeArtifact(row: Row): AdjudicationFreezeArtifact {
  const content = bytes(row['content']);
  return AdjudicationFreezeArtifactSchema.parse({
    id: row['id'],
    organizationId: row['organizationId'],
    projectId: row['projectId'],
    adjudicationSessionId: row['adjudicationSessionId'],
    adjudicationFreezeId: row['adjudicationFreezeId'],
    kind: row['kind'],
    contentBase64: content.toString('base64'),
    contentSha256: row['contentSha256'],
    rendererVersion: row['rendererVersion'],
    createdAt: iso(row['createdAt']),
  });
}

function mapFreeze(row: Row, artifactRows: readonly Row[]): AdjudicationFreeze {
  const snapshot = bytes(row['snapshot']);
  return AdjudicationFreezeSchema.parse({
    id: row['id'],
    organizationId: row['organizationId'],
    projectId: row['projectId'],
    adjudicationSessionId: row['adjudicationSessionId'],
    snapshotBase64: snapshot.toString('base64'),
    snapshotSha256: row['snapshotSha256'],
    createdByPersonId: row['createdByPersonId'],
    createdBySessionId: row['createdSessionId'] ?? null,
    createdAt: iso(row['createdAt']),
    artifacts: artifactRows
      .slice()
      .sort((left, right) => String(left['kind']).localeCompare(String(right['kind'])))
      .map(mapFreezeArtifact),
  });
}

function objectWithoutAuthoritative(value: Record<string, unknown>): Record<string, unknown> {
  const rest = { ...value };
  delete rest['authoritative'];
  return rest;
}

function mapSession(row: Row): AdjudicationSession {
  return AdjudicationSessionSchema.parse({
    id: row['id'],
    organizationId: row['organizationId'],
    programId: row['programId'],
    projectId: row['projectId'],
    requirementSetId: row['requirementSetId'],
    documentRevisionId: row['sourceDocumentRevisionId'],
    sourceRequirementId: row['sourceRequirementId'],
    engagementPackRevisionId: row['engagementPackRevisionId'],
    tailoringSchemeId: row['tailoringSchemeId'],
    status: row['state'],
    createdByPersonId: row['createdByPersonId'],
    createdBySessionId: row['createdSessionId'] ?? null,
    createdAt: iso(row['createdAt']),
    updatedAt: iso(row['updatedAt']),
    frozenByPersonId: row['frozenByPersonId'] ?? null,
    frozenAt: nullableIso(row['frozenAt']),
    supersededAt: nullableIso(row['supersededAt']),
  });
}

function mapSessionRequirement(row: Row): AdjudicationSessionRequirement {
  return AdjudicationSessionRequirementSchema.parse({
    id: row['id'],
    organizationId: row['organizationId'],
    projectId: row['projectId'],
    adjudicationSessionId: row['adjudicationSessionId'],
    ordinal: row['ordinal'],
    requirementSetId: row['requirementSetId'],
    sourceDocumentRevisionId: row['sourceDocumentRevisionId'],
    sourceRequirementId: row['sourceRequirementId'],
    engagementPackRevisionId: row['engagementPackRevisionId'],
    baselineSha256: row['baselineSha256'],
    createdByPersonId: row['createdByPersonId'],
    createdBySessionId: row['createdSessionId'] ?? null,
    createdAt: iso(row['createdAt']),
  });
}

function mapStalenessResolution(row: Row): AdjudicationStalenessResolution {
  return AdjudicationStalenessResolutionSchema.parse({
    id: row['id'],
    organizationId: row['organizationId'],
    projectId: row['projectId'],
    adjudicationSessionId: row['adjudicationSessionId'],
    sourceRequirementId: row['sourceRequirementId'],
    stalenessFlagId: row['stalenessFlagId'],
    resolutionKind: row['resolutionKind'],
    rationale: row['rationale'],
    resolvedByPersonId: row['resolvedByPersonId'],
    resolvedSessionId: row['resolvedSessionId'] ?? null,
    createdAt: iso(row['createdAt']),
  });
}

function mapStalenessFlag(
  row: Row,
  dependency: Row,
  resolution: Row | null,
): AdjudicationStalenessFlag {
  return AdjudicationStalenessFlagSchema.parse({
    id: row['id'],
    organizationId: row['organizationId'],
    projectId: row['projectId'],
    adjudicationSessionId: row['adjudicationSessionId'],
    sourceRequirementId: row['sourceRequirementId'],
    dependencyId: row['dependencyId'],
    dependencyKind: dependency['dependencyKind'],
    requirementJudgmentId: dependency['requirementJudgmentId'] ?? null,
    actionRecordId: dependency['actionRecordId'] ?? null,
    supersededClaimId: row['supersededClaimId'],
    successorClaimId: row['successorClaimId'],
    openedAt: iso(row['openedAt']),
    resolution: resolution === null ? null : mapStalenessResolution(resolution),
  });
}

function mapPackRevision(row: Row): EngagementPackRevision {
  return EngagementPackRevisionSchema.parse({
    id: row['id'],
    organizationId: row['organizationId'],
    engagementPackId: row['engagementPackId'],
    revision: row['revision'],
    configuration: row['configuration'],
    contentSha256: row['contentSha256'],
    supersedesEngagementPackRevisionId: row['supersedesEngagementPackRevisionId'] ?? null,
    createdByPersonId: row['createdByPersonId'],
    createdAt: iso(row['createdAt']),
  });
}

function mapRequirement(row: Row) {
  return SourceRequirementSchema.parse({
    id: row['id'],
    organizationId: row['organizationId'],
    documentRevisionId: row['documentRevisionId'],
    sourceTag: row['sourceTag'],
    verbatimText: row['verbatimText'],
    sourceModality: row['sourceModality'] ?? null,
    locator: RequirementLocatorSchema.parse({
      page: row['locatorPage'] ?? null,
      section: row['locatorSection'] ?? null,
      structuralKind: row['structuralKind'],
      offsetStart: row['offsetStart'] ?? null,
      offsetEnd: row['offsetEnd'] ?? null,
      lineStart: row['lineStart'] ?? null,
      lineEnd: row['lineEnd'] ?? null,
      additional: row['locatorAdditional'] ?? {},
    }),
    parentId: row['parentId'] ?? null,
    ordinal: row['ordinal'],
    provenance: row['provenance'],
    createdAt: iso(row['createdAt']),
  });
}

function mapAssessment(row: Row) {
  return TailoringAssessmentSchema.parse({
    id: row['id'],
    organizationId: row['organizationId'],
    projectId: row['projectId'],
    sourceRequirementId: row['sourceRequirementId'],
    applicability: row['applicability'],
    tailoringSchemeId: row['tailoringSchemeId'] ?? null,
    code: row['code'] ?? null,
    rationale: row['rationale'] ?? null,
    adjudicatedByPersonId: row['adjudicatedByPersonId'],
    adjudicatedAt: iso(row['adjudicatedAt']),
    supersedesAssessmentId: row['supersedesAssessmentId'] ?? null,
    supersededAt: nullableIso(row['supersededAt']),
    assistantRunId: row['assistantRunId'] ?? null,
    assistantProposalId: row['assistantProposalId'] ?? null,
  });
}

function mapScheme(scheme: Row, codes: readonly Row[]): TailoringScheme {
  return TailoringSchemeSchema.parse({
    id: scheme['id'],
    projectId: scheme['projectId'],
    name: scheme['name'],
    description: scheme['description'] ?? null,
    codes: codes.map((code) =>
      TailoringCodeDefinitionSchema.parse({
        id: code['codeId'],
        label: code['label'],
        definition: code['definition'],
        requiresRationale: code['requiresRationale'],
        requiresEvidence: code['requiresEvidence'],
        countsAsGap: code['countsAsGap'],
        requiresExternalAcceptance: code['requiresExternalAcceptance'],
        isTerminal: code['isTerminal'],
      }),
    ),
  });
}

function mapClaim(row: Row): SessionClaim {
  return SessionClaimSchema.parse({
    id: row['id'],
    organizationId: row['organizationId'],
    projectId: row['projectId'],
    adjudicationSessionId: row['adjudicationSessionId'],
    logicalId: row['logicalId'],
    sourceRequirementId: row['sourceRequirementId'] ?? null,
    kind: row['kind'],
    statement: row['statement'],
    structuredValue: row['structuredValue'],
    sourceLabel: row['sourceLabel'] ?? null,
    sourceDocumentRevisionId: row['sourceDocumentRevisionId'] ?? null,
    evidenceDocumentRevisionId: row['evidenceDocumentRevisionId'] ?? null,
    confidence: row['confidence'],
    approvalState: row['approvalState'],
    ownerPersonId: row['ownerPersonId'] ?? null,
    effectiveAt: nullableIso(row['effectiveAt']),
    approvedByPersonId: row['approvedByPersonId'] ?? null,
    approvedAt: nullableIso(row['approvedAt']),
    supersedesSessionClaimId: row['supersedesClaimId'] ?? null,
    supersededAt: nullableIso(row['supersededAt']),
    createdByPersonId: row['createdByPersonId'],
    createdBySessionId: row['createdSessionId'] ?? null,
    createdAt: iso(row['createdAt']),
  });
}

function mapTurn(row: Row): AdvisorTurn {
  const base = {
    id: row['id'],
    organizationId: row['organizationId'],
    projectId: row['projectId'],
    adjudicationSessionId: row['adjudicationSessionId'],
    sourceRequirementId: row['sourceRequirementId'],
    assistantRunId: row['assistantRunId'] ?? null,
    replyToAdvisorTurnId: row['replyToAdvisorTurnId'] ?? null,
    createdByPersonId: row['actorPersonId'],
    createdBySessionId: row['actorSessionId'] ?? null,
    createdAt: iso(row['createdAt']),
  };

  if (row['kind'] === 'HUMAN_ANSWER') {
    return AdvisorTurnSchema.parse({
      ...base,
      kind: 'HUMAN_ANSWER',
      assistantRunId: null,
      question: null,
      answer: { answer: row['renderedMessage'] },
      proposal: null,
    });
  }

  if (row['kind'] === 'ASSISTANT_QUESTION') {
    return AdvisorTurnSchema.parse({
      ...base,
      kind: 'ASSISTANT_QUESTION',
      replyToAdvisorTurnId: null,
      question: row['outputSnapshot'],
      answer: null,
      proposal: null,
    });
  }

  return AdvisorTurnSchema.parse({
    ...base,
    kind: 'ASSISTANT_PROPOSAL',
    question: null,
    answer: null,
    proposal: row['outputSnapshot'],
  });
}

function mapJudgment(row: Row): RequirementJudgment {
  const base = {
    id: row['id'],
    organizationId: row['organizationId'],
    projectId: row['projectId'],
    adjudicationSessionId: row['adjudicationSessionId'],
    sourceRequirementId: row['sourceRequirementId'],
    advisorProposalTurnId: row['advisorProposalTurnId'] ?? null,
    adjudicatedByPersonId: row['acceptedByPersonId'],
    adjudicatedBySessionId: row['acceptedSessionId'] ?? null,
    adjudicatedAt: iso(row['acceptedAt']),
    supersedesRequirementJudgmentId: row['supersedesJudgmentId'] ?? null,
    supersededAt: nullableIso(row['supersededAt']),
    value: row['value'],
  };

  if (row['dimension'] === 'CONTRACT_DISPOSITION') {
    return ContractDispositionJudgmentSchema.parse({ ...base, dimension: row['dimension'] });
  }
  if (row['dimension'] === 'EXECUTION_READINESS') {
    return ExecutionReadinessJudgmentSchema.parse({ ...base, dimension: row['dimension'] });
  }
  return ResponsibilityAuthorityJudgmentSchema.parse({ ...base, dimension: row['dimension'] });
}

function mapWorkPackage(row: Row): WorkPackage {
  return WorkPackageSchema.parse({
    ...(row['details'] as Row),
    id: row['id'],
    organizationId: row['organizationId'],
    projectId: row['projectId'],
    adjudicationSessionId: row['adjudicationSessionId'],
    advisorProposalTurnId: row['advisorProposalTurnId'],
    state: row['state'],
    createdByPersonId: row['createdByPersonId'],
    createdAt: iso(row['createdAt']),
    confirmedByPersonId: row['confirmedByPersonId'] ?? null,
    confirmedAt: nullableIso(row['confirmedAt']),
  });
}

function mapConfirmationLink(row: Row) {
  return ActionRecordConfirmationLinkSchema.parse({
    id: row['id'],
    organizationId: row['organizationId'],
    projectId: row['projectId'],
    adjudicationSessionId: row['adjudicationSessionId'],
    actionRecordId: row['actionRecordId'],
    workItemId: row['workItemId'],
    confirmedByPersonId: row['confirmedByPersonId'],
    confirmedAt: iso(row['confirmedAt']),
  });
}

function mapAction(row: Row, confirmationLink: Row | null): ActionRecord {
  return ActionRecordSchema.parse({
    ...(row['details'] as Row),
    workPackageId: row['workPackageId'] ?? null,
    id: row['id'],
    organizationId: row['organizationId'],
    projectId: row['projectId'],
    adjudicationSessionId: row['adjudicationSessionId'],
    advisorProposalTurnId: row['advisorProposalTurnId'],
    state: row['state'],
    createdByPersonId: row['createdByPersonId'],
    createdAt: iso(row['createdAt']),
    confirmationLink: confirmationLink === null ? null : mapConfirmationLink(confirmationLink),
    supersededAt: nullableIso(row['supersededAt']),
  });
}

function summaryFor(
  row: Row,
  status: 'PENDING' | 'QUESTIONED' | 'PROPOSED' | 'FAILED',
  failure: AdjudicationAdvisorRunFailure | null,
): AdjudicationAdvisorRunSummary {
  const operation = asRow(row['inputSnapshot'])['operation'];
  if (operation !== 'ASK_FOCUSED_QUESTION' && operation !== 'PROPOSE_AFTER_ANSWER') {
    throw new Error('The adjudication advisor run has an invalid immutable input operation.');
  }
  return AdjudicationAdvisorRunSummarySchema.parse({
    id: row['id'],
    organizationId: row['organizationId'],
    projectId: row['projectId'],
    adjudicationSessionId: row['adjudicationSessionId'],
    sourceRequirementId: row['sourceRequirementId'],
    operation,
    status,
    retryOfAssistantRunId: row['retryOfAssistantRunId'] ?? null,
    model: row['model'],
    reasoningLevel: row['reasoningLevel'],
    promptTemplateVersion: row['promptTemplateVersion'],
    requestedAt: iso(row['requestedAt']),
    failure,
  });
}

function failureFor(row: Row): AdjudicationAdvisorRunFailure {
  return {
    code: row['code'] as AdjudicationAdvisorRunFailure['code'],
    message: row['message'] as string,
    occurredAt: iso(row['occurredAt']),
  };
}

function isContextConflict(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.message.includes('Adjudication advisor input snapshot') ||
      error.message.includes('Adjudication session context changed'))
  );
}

function isAdvisorAdmissionConflict(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.message.includes('pending advisor run') ||
      error.message.includes('cannot start until the active transcript cycle is complete') ||
      error.message.includes('already has its advisor proposal'))
  );
}

@Injectable()
export class PrismaAdjudicationStore implements AdjudicationPhase2Store {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
    @Inject(AuditService)
    private readonly audit: AuditService,
  ) {}

  async list(
    organizationId: string,
    query: AdjudicationSessionListQuery,
  ): Promise<readonly AdjudicationSessionListItem[]> {
    const sessions = await this.prisma.adjudicationSession.findMany({
      where: {
        organizationId,
        projectId: query.projectId,
        ...(query.status === null ? {} : { state: query.status }),
      },
    });

    if (sessions.length === 0) {
      return [];
    }

    const sessionIds = sessions.map((session) => session.id);
    const [requirements, claims, turns, judgments, packages, actions, confirmationLinks, runs] =
      await Promise.all([
        this.prisma.sourceRequirement.findMany({
          where: {
            organizationId,
            id: { in: sessions.map((session) => session.sourceRequirementId) },
          },
          select: { id: true, sourceTag: true },
        }),
        this.prisma.sessionClaim.findMany({
          where: {
            organizationId,
            projectId: query.projectId,
            adjudicationSessionId: { in: sessionIds },
          },
          select: { adjudicationSessionId: true, createdAt: true, supersededAt: true },
        }),
        this.prisma.advisorTurn.findMany({
          where: {
            organizationId,
            projectId: query.projectId,
            adjudicationSessionId: { in: sessionIds },
          },
          select: { adjudicationSessionId: true, createdAt: true },
        }),
        this.prisma.requirementJudgment.findMany({
          where: {
            organizationId,
            projectId: query.projectId,
            adjudicationSessionId: { in: sessionIds },
          },
          select: {
            adjudicationSessionId: true,
            createdAt: true,
            acceptedAt: true,
            supersededAt: true,
          },
        }),
        this.prisma.workPackage.findMany({
          where: {
            organizationId,
            projectId: query.projectId,
            adjudicationSessionId: { in: sessionIds },
          },
          select: {
            adjudicationSessionId: true,
            createdAt: true,
            acceptedAt: true,
            confirmedAt: true,
          },
        }),
        this.prisma.actionRecord.findMany({
          where: {
            organizationId,
            projectId: query.projectId,
            adjudicationSessionId: { in: sessionIds },
          },
          select: {
            adjudicationSessionId: true,
            createdAt: true,
            acceptedAt: true,
            confirmedAt: true,
            supersededAt: true,
          },
        }),
        this.prisma.actionRecordConfirmationLink.findMany({
          where: {
            organizationId,
            projectId: query.projectId,
            adjudicationSessionId: { in: sessionIds },
          },
          select: { adjudicationSessionId: true, confirmedAt: true },
        }),
        this.prisma.assistantRun.findMany({
          where: {
            organizationId,
            projectId: query.projectId,
            adjudicationSessionId: { in: sessionIds },
          },
          select: { id: true, adjudicationSessionId: true, requestedAt: true },
        }),
      ]);
    const runIds = runs.map((run) => run.id);
    const failures =
      runIds.length === 0
        ? []
        : await this.prisma.assistantRunFailure.findMany({
            where: { organizationId, assistantRunId: { in: runIds } },
            select: { assistantRunId: true, occurredAt: true },
          });

    const activityAt = new Map(
      sessions.map((session) => [
        session.id,
        latestTimestamp(session.createdAt, session.updatedAt),
      ]),
    );
    const recordActivity = (sessionId: string, ...timestamps: (Date | null | undefined)[]) => {
      const current = activityAt.get(sessionId);
      if (current === undefined) {
        return;
      }
      activityAt.set(sessionId, timestamps.reduce(latestTimestamp, current));
    };
    for (const claim of claims) {
      recordActivity(claim.adjudicationSessionId, claim.createdAt, claim.supersededAt);
    }
    for (const turn of turns) {
      recordActivity(turn.adjudicationSessionId, turn.createdAt);
    }
    for (const judgment of judgments) {
      recordActivity(
        judgment.adjudicationSessionId,
        judgment.createdAt,
        judgment.acceptedAt,
        judgment.supersededAt,
      );
    }
    for (const workPackage of packages) {
      recordActivity(
        workPackage.adjudicationSessionId,
        workPackage.createdAt,
        workPackage.acceptedAt,
        workPackage.confirmedAt,
      );
    }
    for (const action of actions) {
      recordActivity(
        action.adjudicationSessionId,
        action.createdAt,
        action.acceptedAt,
        action.confirmedAt,
        action.supersededAt,
      );
    }
    for (const confirmationLink of confirmationLinks) {
      recordActivity(confirmationLink.adjudicationSessionId, confirmationLink.confirmedAt);
    }
    const sessionIdByRunId = new Map(
      runs.flatMap((run) =>
        run.adjudicationSessionId === null ? [] : [[run.id, run.adjudicationSessionId] as const],
      ),
    );
    for (const run of runs) {
      if (run.adjudicationSessionId !== null) {
        recordActivity(run.adjudicationSessionId, run.requestedAt);
      }
    }
    for (const failure of failures) {
      const sessionId = sessionIdByRunId.get(failure.assistantRunId);
      if (sessionId !== undefined) {
        recordActivity(sessionId, failure.occurredAt);
      }
    }

    const sourceTags = new Map(
      requirements.map((requirement) => [requirement.id, requirement.sourceTag]),
    );

    return sessions
      .map((raw) => {
        const session = mapSession(asRow(raw));
        return AdjudicationSessionListItemSchema.parse({
          session,
          sourceTag:
            sourceTags.get(session.sourceRequirementId) ?? 'Unavailable source requirement',
          status: session.status,
          updatedAt: (activityAt.get(session.id) ?? raw.updatedAt).toISOString(),
        });
      })
      .sort(
        (left, right) =>
          right.updatedAt.localeCompare(left.updatedAt) ||
          right.session.id.localeCompare(left.session.id),
      );
  }

  async listCandidates(
    organizationId: string,
    query: AdjudicationSessionCandidateQuery,
  ): Promise<readonly AdjudicationSessionCandidate[]> {
    const revisions = await this.prisma.engagementPackRevision.findMany({
      where: { organizationId, projectId: query.projectId },
      orderBy: [{ revision: 'desc' }, { id: 'desc' }],
      select: {
        requirementSetId: true,
        sourceDocumentRevisionId: true,
        configuration: true,
      },
    });
    const configured = revisions.flatMap((revision) => {
      const configuration = EngagementPackRevisionConfigurationSchema.safeParse(
        revision.configuration,
      );
      return configuration.success
        ? configuration.data.sourceRequirementIds.map((sourceRequirementId) => ({
            sourceRequirementId,
            requirementSetId: revision.requirementSetId,
            sourceDocumentRevisionId: revision.sourceDocumentRevisionId,
          }))
        : [];
    });
    if (configured.length === 0) {
      return [];
    }

    const sourceRequirementIds = [...new Set(configured.map((item) => item.sourceRequirementId))];
    const [requirements, assessments, nativeJudgments, activeSessions] = await Promise.all([
      this.prisma.sourceRequirement.findMany({
        where: { organizationId, id: { in: sourceRequirementIds } },
        select: { id: true, requirementSetId: true, documentRevisionId: true, sourceTag: true },
      }),
      this.prisma.tailoringAssessment.findMany({
        where: {
          organizationId,
          projectId: query.projectId,
          sourceRequirementId: { in: sourceRequirementIds },
          supersededAt: null,
        },
        select: { sourceRequirementId: true },
      }),
      this.prisma.requirementJudgment.findMany({
        where: {
          organizationId,
          projectId: query.projectId,
          sourceRequirementId: { in: sourceRequirementIds },
          dimension: 'CONTRACT_DISPOSITION',
          supersededAt: null,
        },
        select: { sourceRequirementId: true },
      }),
      this.prisma.adjudicationSession.findMany({
        where: {
          organizationId,
          projectId: query.projectId,
          sourceRequirementId: { in: sourceRequirementIds },
          state: { in: ['DRAFT', 'IN_REVIEW', 'FROZEN'] },
        },
        select: { sourceRequirementId: true },
      }),
    ]);
    const requirementById = new Map(
      requirements.map((requirement) => [requirement.id, requirement]),
    );
    const assessedIds = new Set([
      ...assessments.map((assessment) => assessment.sourceRequirementId),
      ...nativeJudgments.map((judgment) => judgment.sourceRequirementId),
      ...activeSessions.map((session) => session.sourceRequirementId),
    ]);
    const candidates = new Map<string, AdjudicationSessionCandidate>();

    for (const configuredRequirement of configured) {
      if (assessedIds.has(configuredRequirement.sourceRequirementId)) {
        continue;
      }
      const requirement = requirementById.get(configuredRequirement.sourceRequirementId);
      if (
        requirement === undefined ||
        requirement.requirementSetId !== configuredRequirement.requirementSetId ||
        requirement.documentRevisionId !== configuredRequirement.sourceDocumentRevisionId
      ) {
        continue;
      }
      candidates.set(
        requirement.id,
        AdjudicationSessionCandidateSchema.parse({
          projectId: query.projectId,
          requirementSetId: requirement.requirementSetId,
          sourceRequirementId: requirement.id,
          sourceTag: requirement.sourceTag,
        }),
      );
    }

    return [...candidates.values()].sort((left, right) =>
      left.sourceTag.localeCompare(right.sourceTag),
    );
  }

  async findDetail(
    organizationId: string,
    projectId: string,
    adjudicationSessionId: string,
  ): Promise<AdjudicationSessionDetail | null> {
    const sessionRow = await this.prisma.adjudicationSession.findFirst({
      where: { organizationId, projectId, id: adjudicationSessionId },
    });
    if (sessionRow === null) {
      return null;
    }
    const session = mapSession(asRow(sessionRow));

    const [
      packRevisionRow,
      requirementRow,
      schemeRow,
      claims,
      turns,
      judgments,
      packages,
      actions,
    ] = await Promise.all([
      this.prisma.engagementPackRevision.findFirst({
        where: { organizationId, id: session.engagementPackRevisionId },
      }),
      this.prisma.sourceRequirement.findFirst({
        where: {
          organizationId,
          id: session.sourceRequirementId,
          requirementSetId: session.requirementSetId,
        },
      }),
      this.prisma.tailoringScheme.findFirst({
        where: { organizationId, projectId, id: session.tailoringSchemeId },
      }),
      this.prisma.sessionClaim.findMany({
        where: { organizationId, projectId, adjudicationSessionId: session.id },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.advisorTurn.findMany({
        where: { organizationId, projectId, adjudicationSessionId: session.id },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.requirementJudgment.findMany({
        where: {
          organizationId,
          projectId,
          adjudicationSessionId: session.id,
          sourceRequirementId: session.sourceRequirementId,
        },
        orderBy: [{ acceptedAt: 'desc' }, { id: 'desc' }],
      }),
      this.prisma.workPackage.findMany({
        where: { organizationId, projectId, adjudicationSessionId: session.id },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.actionRecord.findMany({
        where: { organizationId, projectId, adjudicationSessionId: session.id },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
    ]);

    if (packRevisionRow === null || requirementRow === null || schemeRow === null) {
      // This should be unreachable after the composite FKs, but do not return
      // a partly reconstructed record if an older database was corrupted.
      return null;
    }

    const [codes, currentAssessment, evidenceSummaries, latestRun] = await Promise.all([
      this.prisma.tailoringCode.findMany({
        where: { organizationId, tailoringSchemeId: session.tailoringSchemeId },
        orderBy: [{ codeId: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.tailoringAssessment.findFirst({
        where: {
          organizationId,
          projectId,
          sourceRequirementId: session.sourceRequirementId,
          supersededAt: null,
        },
      }),
      this.prisma.tailoringEvidenceLink.findMany({
        where: {
          organizationId,
          projectId,
          sourceRequirementId: session.sourceRequirementId,
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.assistantRun.findFirst({
        where: {
          organizationId,
          projectId,
          adjudicationSessionId: session.id,
          kind: 'ADJUDICATION_ADVISOR',
        },
        orderBy: [{ requestedAt: 'desc' }, { id: 'desc' }],
      }),
    ]);

    const actionIds = actions.map((action) => action.id);
    const confirmationLinks =
      actionIds.length === 0
        ? []
        : await this.prisma.actionRecordConfirmationLink.findMany({
            where: { organizationId, actionRecordId: { in: actionIds } },
          });
    const linkByAction = new Map(
      confirmationLinks.map((link) => [link.actionRecordId, asRow(link)]),
    );

    let latestAdvisorRun: AdjudicationAdvisorRunSummary | null = null;
    if (latestRun !== null) {
      const run = asRow(latestRun);
      const [failureRow, terminalTurn] = await Promise.all([
        this.prisma.assistantRunFailure.findFirst({
          where: { organizationId, assistantRunId: latestRun.id },
        }),
        this.prisma.advisorTurn.findFirst({
          where: { organizationId, assistantRunId: latestRun.id },
        }),
      ]);
      const terminalKind = terminalTurn?.kind;
      latestAdvisorRun = summaryFor(
        run,
        failureRow !== null
          ? 'FAILED'
          : terminalKind === 'ASSISTANT_PROPOSAL'
            ? 'PROPOSED'
            : terminalKind === 'ASSISTANT_QUESTION'
              ? 'QUESTIONED'
              : 'PENDING',
        failureRow === null ? null : failureFor(asRow(failureRow)),
      );
    }

    const currentByDimension = new Map<string, RequirementJudgment>();
    for (const raw of judgments) {
      const judgment = mapJudgment(asRow(raw));
      if (judgment.supersededAt === null && !currentByDimension.has(judgment.dimension)) {
        currentByDimension.set(judgment.dimension, judgment);
      }
    }

    return AdjudicationSessionDetailSchema.parse({
      session,
      engagementPackRevision: mapPackRevision(asRow(packRevisionRow)),
      requirement: mapRequirement(asRow(requirementRow)),
      currentAssessment:
        currentAssessment === null ? null : mapAssessment(asRow(currentAssessment)),
      tailoringScheme: mapScheme(asRow(schemeRow), asRows(codes)),
      claims: claims.map((claim) => mapClaim(asRow(claim))),
      linkedEvidenceSummaries: evidenceSummaries.map((evidence) =>
        TailoringEvidenceSummarySchema.parse({
          id: evidence.id,
          projectId: evidence.projectId,
          sourceRequirementId: evidence.sourceRequirementId,
          tailoringAssessmentId: evidence.tailoringAssessmentId,
          artifactDocumentRevisionId: evidence.artifactDocumentRevisionId,
          summary: evidence.summary,
          sourceLabel: evidence.sourceLabel,
        }),
      ),
      advisorTurns: turns.map((turn) => mapTurn(asRow(turn))),
      latestAdvisorRun,
      currentJudgments: CurrentRequirementJudgmentsSchema.parse({
        contractDisposition: currentByDimension.get('CONTRACT_DISPOSITION') ?? null,
        executionReadiness: currentByDimension.get('EXECUTION_READINESS') ?? null,
        responsibilityAuthority: currentByDimension.get('RESPONSIBILITY_AUTHORITY') ?? null,
      }),
      workPackages: packages.map((workPackage) => mapWorkPackage(asRow(workPackage))),
      actionRecords: actions.map((action) =>
        mapAction(asRow(action), linkByAction.get(action.id) ?? null),
      ),
    });
  }

  async listMembership(
    organizationId: string,
    projectId: string,
    adjudicationSessionId: string,
  ): Promise<readonly AdjudicationSessionRequirement[]> {
    const rows = await this.prisma.adjudicationSessionRequirement.findMany({
      where: { organizationId, projectId, adjudicationSessionId },
      orderBy: [{ ordinal: 'asc' }, { id: 'asc' }],
    });
    return rows.map((row) => mapSessionRequirement(asRow(row)));
  }

  async listStaleness(
    organizationId: string,
    query: AdjudicationStalenessListQuery,
  ): Promise<readonly AdjudicationStalenessFlag[]> {
    const flags = await this.prisma.adjudicationStalenessFlag.findMany({
      where: {
        organizationId,
        projectId: query.projectId,
        adjudicationSessionId: query.adjudicationSessionId,
      },
      orderBy: [{ openedAt: 'asc' }, { id: 'asc' }],
    });
    if (flags.length === 0) {
      return [];
    }

    const flagIds = flags.map((flag) => flag.id);
    const dependencyIds = flags.map((flag) => flag.dependencyId);
    const [dependencies, resolutions] = await Promise.all([
      this.prisma.adjudicationClaimDependency.findMany({
        where: { organizationId, id: { in: dependencyIds } },
      }),
      this.prisma.adjudicationStalenessResolution.findMany({
        where: { organizationId, stalenessFlagId: { in: flagIds } },
      }),
    ]);
    const dependencyById = new Map(
      dependencies.map((dependency) => [dependency.id, asRow(dependency)]),
    );
    const resolutionByFlagId = new Map(
      resolutions.map((resolution) => [resolution.stalenessFlagId, asRow(resolution)]),
    );

    return flags
      .map((flag) => {
        const dependency = dependencyById.get(flag.dependencyId);
        if (dependency === undefined) {
          throw new Error('The database returned a staleness flag without its dependency.');
        }
        return mapStalenessFlag(asRow(flag), dependency, resolutionByFlagId.get(flag.id) ?? null);
      })
      .filter((flag) => !query.unresolvedOnly || flag.resolution === null);
  }

  async resolveStaleness(
    organizationId: string,
    actorPersonId: string,
    actorSessionId: string | null,
    command: AdjudicationStalenessResolveRequest,
  ): Promise<AdjudicationStalenessResolutionResult> {
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const flag = await transaction.adjudicationStalenessFlag.findFirst({
          where: {
            organizationId,
            projectId: command.projectId,
            adjudicationSessionId: command.adjudicationSessionId,
            id: command.stalenessFlagId,
          },
        });
        if (flag === null) {
          return { kind: 'NOT_FOUND' };
        }
        const existing = await transaction.adjudicationStalenessResolution.findFirst({
          where: { organizationId, stalenessFlagId: flag.id },
          select: { id: true },
        });
        if (existing !== null) {
          return { kind: 'ALREADY_RESOLVED' };
        }
        const resolution = await transaction.adjudicationStalenessResolution.create({
          data: {
            id: uuidv7(),
            organizationId,
            projectId: command.projectId,
            adjudicationSessionId: command.adjudicationSessionId,
            sourceRequirementId: flag.sourceRequirementId,
            stalenessFlagId: flag.id,
            resolutionKind: command.resolutionKind,
            rationale: command.rationale,
            resolvedByPersonId: actorPersonId,
            resolvedSessionId: actorSessionId,
          },
        });
        return { kind: 'RESOLVED', resolution: mapStalenessResolution(asRow(resolution)) };
      });
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 'P2002'
      ) {
        return { kind: 'ALREADY_RESOLVED' };
      }
      throw error;
    }
  }

  async previewFreeze(
    organizationId: string,
    projectId: string,
    adjudicationSessionId: string,
  ): Promise<AdjudicationFreezePreview | null> {
    return this.prisma.$transaction(async (transaction) => {
      const context = await this.loadFreezeContext(
        transaction,
        organizationId,
        projectId,
        adjudicationSessionId,
      );
      return context === null ? null : this.freezePreviewFromContext(context);
    });
  }

  async freeze(
    organizationId: string,
    actorPersonId: string,
    actorSessionId: string | null,
    projectId: string,
    adjudicationSessionId: string,
  ): Promise<AdjudicationFreezeResult> {
    try {
      return await this.prisma.$transaction(async (transaction) => {
        if (
          !(await this.lockSession(transaction, {
            organizationId,
            projectId,
            adjudicationSessionId,
          }))
        ) {
          return { kind: 'NOT_FOUND' };
        }

        const existingSession = await transaction.adjudicationSession.findFirst({
          where: { organizationId, projectId, id: adjudicationSessionId },
        });
        if (existingSession === null) {
          return { kind: 'NOT_FOUND' };
        }
        if (existingSession.state === 'FROZEN') {
          const existing = await this.findFreezeInTransaction(
            transaction,
            organizationId,
            projectId,
            adjudicationSessionId,
          );
          return { kind: 'ALREADY_FROZEN', freeze: existing };
        }

        const context = await this.loadFreezeContext(
          transaction,
          organizationId,
          projectId,
          adjudicationSessionId,
        );
        if (context === null) {
          return { kind: 'NOT_FOUND' };
        }
        const preview = this.freezePreviewFromContext(context);
        if (!preview.eligible) {
          return { kind: 'INCOMPLETE', preview };
        }

        const snapshot = this.buildFreezeSnapshot(context);
        const freezeRow = await transaction.adjudicationFreeze.create({
          data: {
            id: uuidv7(),
            organizationId,
            projectId,
            adjudicationSessionId,
            snapshot: snapshot.bytes as unknown as Prisma.Bytes,
            snapshotSha256: snapshot.sha256,
            createdByPersonId: actorPersonId,
            createdSessionId: actorSessionId,
          },
        });

        for (const artifact of snapshot.artifacts) {
          await transaction.adjudicationFreezeArtifact.create({
            data: {
              id: uuidv7(),
              organizationId,
              projectId,
              adjudicationSessionId,
              adjudicationFreezeId: freezeRow.id,
              kind: artifact.kind,
              content: artifact.bytes as unknown as Prisma.Bytes,
              contentSha256: artifact.sha256,
              rendererVersion: 'forgeops-adjudication-renderer/v1',
            },
          });
        }

        await transaction.adjudicationSession.update({
          where: { id: adjudicationSessionId },
          data: {
            state: 'FROZEN',
            frozenByPersonId: actorPersonId,
            frozenAt: new Date(),
          },
        });

        const artifacts = await transaction.adjudicationFreezeArtifact.findMany({
          where: { organizationId, adjudicationFreezeId: freezeRow.id },
        });
        return {
          kind: 'FROZEN',
          freeze: mapFreeze(asRow(freezeRow), asRows(artifacts)),
        };
      });
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 'P2002'
      ) {
        const existing = await this.findFreeze(organizationId, projectId, adjudicationSessionId);
        return { kind: 'ALREADY_FROZEN', freeze: existing };
      }
      throw error;
    }
  }

  async findFreeze(
    organizationId: string,
    projectId: string,
    adjudicationSessionId: string,
  ): Promise<AdjudicationFreeze | null> {
    return this.findFreezeInTransaction(
      this.prisma,
      organizationId,
      projectId,
      adjudicationSessionId,
    );
  }

  async loadAdvisorContext(
    organizationId: string,
    projectId: string,
    adjudicationSessionId: string,
    sourceRequirementId: string,
  ): Promise<AdjudicationAdvisorContextLoad | null> {
    const detail = await this.findDetail(organizationId, projectId, adjudicationSessionId);
    if (detail === null || detail.session.sourceRequirementId !== sourceRequirementId) {
      return null;
    }

    return { kind: 'FOUND', detail };
  }

  async loadFailedProposalRetryInput(
    organizationId: string,
    projectId: string,
    adjudicationSessionId: string,
    retryOfAssistantRunId: string,
  ): Promise<AdjudicationAdvisorProposalInput | null> {
    return this.prisma.$transaction(async (transaction) => {
      const run = await transaction.assistantRun.findFirst({
        where: {
          organizationId,
          projectId,
          adjudicationSessionId,
          id: retryOfAssistantRunId,
          kind: 'ADJUDICATION_ADVISOR',
        },
      });
      if (run === null) {
        return null;
      }
      if (
        !(await this.lockSessionCell(transaction, {
          organizationId,
          projectId,
          adjudicationSessionId,
          sourceRequirementId: run.sourceRequirementId,
        }))
      ) {
        return null;
      }
      await this.recoverAbandonedAdvisorRuns(
        transaction,
        {
          organizationId,
          projectId,
          adjudicationSessionId,
          sourceRequirementId: run.sourceRequirementId,
        },
        new Date(),
      );
      const failure = await transaction.assistantRunFailure.findFirst({
        where: { organizationId, assistantRunId: run.id },
        select: { id: true },
      });
      if (failure === null) {
        return null;
      }
      const parsed = AdjudicationAdvisorProposalInputSchema.safeParse(run.inputSnapshot);
      return parsed.success ? parsed.data : null;
    });
  }

  async createSession(
    organizationId: string,
    actorPersonId: string,
    actorSessionId: string | null,
    command: AdjudicationSessionCreateRequest,
  ): Promise<AdjudicationSessionCreateResult> {
    const sourceRequirementIds = command.sourceRequirementIds;
    const [project, requirements] = await Promise.all([
      this.prisma.project.findFirst({
        where: { organizationId, id: command.projectId },
        select: { id: true, programId: true },
      }),
      this.prisma.sourceRequirement.findMany({
        where: {
          organizationId,
          id: { in: sourceRequirementIds },
          requirementSetId: command.requirementSetId,
        },
      }),
    ]);
    const primaryRequirement = requirements.find(
      (requirement) => requirement.id === command.sourceRequirementId,
    );
    if (
      project === null ||
      primaryRequirement === undefined ||
      requirements.length !== sourceRequirementIds.length ||
      requirements.some(
        (requirement) => requirement.documentRevisionId !== primaryRequirement.documentRevisionId,
      )
    ) {
      return { kind: 'NOT_FOUND' };
    }

    const packRevision = await this.prisma.engagementPackRevision.findFirst({
      where: {
        organizationId,
        projectId: command.projectId,
        requirementSetId: command.requirementSetId,
        sourceDocumentRevisionId: primaryRequirement.documentRevisionId,
        ...(command.engagementPackRevisionId === null
          ? {}
          : { id: command.engagementPackRevisionId }),
      },
      orderBy: [{ revision: 'desc' }, { id: 'desc' }],
    });
    if (packRevision === null) {
      return { kind: 'PACK_UNAVAILABLE' };
    }
    const configuration = EngagementPackRevisionConfigurationSchema.safeParse(
      packRevision.configuration,
    );
    if (
      !configuration.success ||
      sourceRequirementIds.some(
        (sourceRequirementId) =>
          !configuration.data.sourceRequirementIds.includes(sourceRequirementId),
      )
    ) {
      return { kind: 'PACK_UNAVAILABLE' };
    }
    const tailoringSchemeId = configuration.data.tailoringSchemeId;

    const [legacyAssessment, nativeContractJudgment, activeSession, activeMembership] =
      await Promise.all([
        this.prisma.tailoringAssessment.findFirst({
          where: {
            organizationId,
            projectId: command.projectId,
            sourceRequirementId: { in: sourceRequirementIds },
            supersededAt: null,
          },
          select: { id: true },
        }),
        this.prisma.requirementJudgment.findFirst({
          where: {
            organizationId,
            projectId: command.projectId,
            sourceRequirementId: { in: sourceRequirementIds },
            dimension: 'CONTRACT_DISPOSITION',
            supersededAt: null,
          },
          select: { id: true },
        }),
        this.prisma.adjudicationSession.findFirst({
          where: {
            organizationId,
            projectId: command.projectId,
            sourceRequirementId: { in: sourceRequirementIds },
            state: { in: ['DRAFT', 'IN_REVIEW', 'FROZEN'] },
          },
          select: { id: true },
        }),
        this.prisma.adjudicationSessionRequirement.findFirst({
          where: {
            organizationId,
            projectId: command.projectId,
            sourceRequirementId: { in: sourceRequirementIds },
          },
          select: { adjudicationSessionId: true },
        }),
      ]);
    const activeMembershipSession =
      activeMembership === null
        ? null
        : await this.prisma.adjudicationSession.findFirst({
            where: {
              organizationId,
              id: activeMembership.adjudicationSessionId,
              state: { in: ['DRAFT', 'IN_REVIEW', 'FROZEN'] },
            },
            select: { id: true },
          });
    if (legacyAssessment !== null) {
      return { kind: 'LEGACY_AUTHORITY_EXISTS' };
    }
    if (nativeContractJudgment !== null) {
      return { kind: 'NATIVE_AUTHORITY_EXISTS' };
    }
    if (activeSession !== null || activeMembershipSession !== null) {
      return { kind: 'ACTIVE_SESSION_EXISTS' };
    }

    let created: Awaited<ReturnType<typeof this.prisma.adjudicationSession.create>>;
    try {
      created = await this.prisma.$transaction(async (transaction) => {
        const session = await transaction.adjudicationSession.create({
          data: {
            id: uuidv7(),
            organizationId,
            programId: project.programId,
            projectId: command.projectId,
            requirementSetId: command.requirementSetId,
            sourceDocumentRevisionId: primaryRequirement.documentRevisionId,
            sourceRequirementId: command.sourceRequirementId,
            engagementPackRevisionId: packRevision.id,
            tailoringSchemeId,
            state: 'IN_REVIEW',
            createdByPersonId: actorPersonId,
            createdSessionId: actorSessionId,
          },
        });
        const requirementById = new Map(
          requirements.map((requirement) => [requirement.id, requirement]),
        );
        for (const [index, sourceRequirementId] of sourceRequirementIds.entries()) {
          const requirement = requirementById.get(sourceRequirementId);
          if (requirement === undefined) {
            throw new Error(
              'A validated session member disappeared before membership persistence.',
            );
          }
          const ordinal = index + 1;
          await transaction.adjudicationSessionRequirement.create({
            data: {
              id: uuidv7(),
              organizationId,
              projectId: command.projectId,
              adjudicationSessionId: session.id,
              ordinal,
              requirementSetId: command.requirementSetId,
              sourceDocumentRevisionId: requirement.documentRevisionId,
              sourceRequirementId: requirement.id,
              engagementPackRevisionId: packRevision.id,
              baselineSha256: sessionRequirementBaselineSha256({
                organizationId,
                projectId: command.projectId,
                adjudicationSessionId: session.id,
                ordinal,
                requirementSetId: command.requirementSetId,
                sourceDocumentRevisionId: requirement.documentRevisionId,
                sourceRequirementId: requirement.id,
                engagementPackRevisionId: packRevision.id,
              }),
              createdByPersonId: actorPersonId,
              createdSessionId: actorSessionId,
            },
          });
        }
        await this.audit.record(transaction, {
          organizationId,
          actorPersonId,
          actorSessionId,
          action: 'adjudication.session.created',
          objectType: 'AdjudicationSession',
          objectId: session.id,
          summary: `Created an adjudication session for ${sourceRequirementIds.length} requirement(s).`,
          details: {
            projectId: command.projectId,
            requirementSetId: command.requirementSetId,
            sourceRequirementId: command.sourceRequirementId,
            sourceRequirementIds,
            engagementPackRevisionId: packRevision.id,
          },
        });
        return session;
      });
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 'P2002'
      ) {
        return { kind: 'ACTIVE_SESSION_EXISTS' };
      }
      throw error;
    }

    return { kind: 'CREATED', session: mapSession(asRow(created)) };
  }

  async recordClaim(
    organizationId: string,
    actorPersonId: string,
    actorSessionId: string | null,
    command: SessionClaimCreateRequest | SessionClaimSupersedeRequest,
  ): Promise<AdjudicationClaimResult> {
    return this.prisma.$transaction(async (transaction) => {
      if (
        !(await this.lockSession(transaction, {
          organizationId,
          projectId: command.projectId,
          adjudicationSessionId: command.adjudicationSessionId,
        }))
      ) {
        return { kind: 'NOT_FOUND' };
      }
      const session = await transaction.adjudicationSession.findFirst({
        where: {
          organizationId,
          projectId: command.projectId,
          id: command.adjudicationSessionId,
        },
      });
      if (session === null) {
        return { kind: 'NOT_FOUND' };
      }
      const supersedesClaimId =
        'supersedesSessionClaimId' in command ? command.supersedesSessionClaimId : null;
      const predecessor =
        supersedesClaimId === null
          ? null
          : await transaction.sessionClaim.findFirst({
              where: {
                organizationId,
                projectId: command.projectId,
                adjudicationSessionId: command.adjudicationSessionId,
                id: supersedesClaimId,
                supersededAt: null,
              },
            });
      if (supersedesClaimId !== null && predecessor === null) {
        return { kind: 'PREDECESSOR_CONFLICT' };
      }
      if (supersedesClaimId === null) {
        const currentClaimCount = await transaction.sessionClaim.count({
          where: {
            organizationId,
            projectId: command.projectId,
            adjudicationSessionId: command.adjudicationSessionId,
            supersededAt: null,
          },
        });
        if (currentClaimCount >= MAX_ADJUDICATION_CONTEXT_ITEMS) {
          return { kind: 'CONTEXT_LIMIT_EXCEEDED' };
        }
      }

      const now = new Date();
      if (predecessor !== null) {
        await transaction.sessionClaim.update({
          where: { id: predecessor.id },
          data: { approvalState: 'SUPERSEDED', supersededAt: now },
        });
      }

      const claim = await transaction.sessionClaim.create({
        data: {
          id: uuidv7(),
          organizationId,
          projectId: command.projectId,
          adjudicationSessionId: command.adjudicationSessionId,
          sourceRequirementId: command.sourceRequirementId,
          logicalId: predecessor?.logicalId ?? uuidv7(),
          kind: command.kind,
          statement: command.statement,
          structuredValue: asJson(command.structuredValue),
          sourceLabel: command.sourceLabel,
          sourceDocumentRevisionId: command.sourceDocumentRevisionId,
          evidenceDocumentRevisionId: command.evidenceDocumentRevisionId,
          confidence: command.confidence,
          approvalState: 'APPROVED',
          ownerPersonId: command.ownerPersonId,
          effectiveAt: command.effectiveAt === null ? null : new Date(command.effectiveAt),
          approvedByPersonId: actorPersonId,
          approvedAt: now,
          createdByPersonId: actorPersonId,
          createdSessionId: actorSessionId,
          supersedesClaimId,
        },
      });
      await this.audit.record(transaction, {
        organizationId,
        actorPersonId,
        actorSessionId,
        // The deferred database audit guard intentionally associates a
        // supersession with its newly inserted immutable successor. The old
        // claim is updated only to mark it retired; the successor is the
        // durable revision that establishes the new claim facts.
        action:
          supersedesClaimId === null
            ? 'adjudication.claim.created'
            : 'adjudication.claim.superseded',
        objectType: 'SessionClaim',
        objectId: claim.id,
        summary:
          supersedesClaimId === null
            ? 'Recorded an immutable adjudication session claim.'
            : 'Superseded a session claim with a new immutable revision.',
        details: {
          adjudicationSessionId: command.adjudicationSessionId,
          sourceRequirementId: command.sourceRequirementId,
          kind: command.kind,
          supersedesSessionClaimId: supersedesClaimId,
        },
      });
      return { kind: 'RECORDED', claim: mapClaim(asRow(claim)) };
    });
  }

  async createQuestionRun(write: AdjudicationRunCreate): Promise<AdjudicationQuestionRunResult> {
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const cell = {
          organizationId: write.organizationId,
          projectId: write.input.projectId,
          adjudicationSessionId: write.input.adjudicationSessionId,
          sourceRequirementId: write.input.sourceRequirementId,
        };
        if (!(await this.lockSessionCell(transaction, cell))) {
          return { kind: 'NOT_FOUND' };
        }
        await this.recoverAbandonedAdvisorRuns(transaction, cell, new Date());
        if (!(await this.retryIsAvailable(transaction, write))) {
          return { kind: 'RETRY_UNAVAILABLE' };
        }
        // This small transaction is an admission gate only: it commits the
        // immutable run before model I/O. Locking the parent session lets a
        // concurrent request see this pending run instead of making a second
        // external model call that would later lose the transcript race.
        if (
          (await this.hasPendingAdvisorRun(transaction, cell)) ||
          (write.input.operation === 'ASK_FOCUSED_QUESTION' &&
            (await this.hasActiveAdvisorCycle(transaction, cell))) ||
          (write.input.operation === 'PROPOSE_AFTER_ANSWER' &&
            (await this.hasProposalForAnswer(transaction, cell, write.input.advisorAnswerTurnId)))
        ) {
          return { kind: 'ADVISOR_CYCLE_ACTIVE' };
        }

        const run = await transaction.assistantRun.create({
          data: this.runData(write),
        });
        await this.audit.record(transaction, {
          organizationId: write.organizationId,
          actorPersonId: write.actorPersonId,
          actorSessionId: write.actorSessionId,
          assistantRunId: run.id,
          action: 'adjudication.advisor.requested',
          objectType: 'AssistantRun',
          objectId: run.id,
          summary:
            write.input.operation === 'ASK_FOCUSED_QUESTION'
              ? `Requested an adjudication advisor question for requirement ${write.input.sourceRequirementId}.`
              : `Retried an adjudication advisor proposal for requirement ${write.input.sourceRequirementId}.`,
          details: this.runAuditDetails(write),
        });
        return { kind: 'CREATED', run: summaryFor(asRow(run), 'PENDING', null) };
      });
    } catch (error) {
      if (isAdvisorAdmissionConflict(error)) {
        return { kind: 'ADVISOR_CYCLE_ACTIVE' };
      }
      if (isContextConflict(error)) {
        return { kind: 'CONTEXT_CONFLICT' };
      }
      throw error;
    }
  }

  async createAnswerAndProposalRun(
    write: AdjudicationAnswerAndRunCreate,
  ): Promise<AdjudicationAnswerRunResult> {
    try {
      return await this.prisma.$transaction(async (transaction) => {
        // Serialize the answer/proposal transition with question admission.
        // The provider call remains outside this transaction below.
        if (
          !(await this.lockSessionCell(transaction, {
            organizationId: write.organizationId,
            projectId: write.input.projectId,
            adjudicationSessionId: write.input.adjudicationSessionId,
            sourceRequirementId: write.input.sourceRequirementId,
          }))
        ) {
          return { kind: 'NOT_FOUND' };
        }
        await this.recoverAbandonedAdvisorRuns(
          transaction,
          {
            organizationId: write.organizationId,
            projectId: write.input.projectId,
            adjudicationSessionId: write.input.adjudicationSessionId,
            sourceRequirementId: write.input.sourceRequirementId,
          },
          new Date(),
        );
        const question = await transaction.advisorTurn.findFirst({
          where: {
            organizationId: write.organizationId,
            projectId: write.input.projectId,
            adjudicationSessionId: write.input.adjudicationSessionId,
            sourceRequirementId: write.input.sourceRequirementId,
            id: write.questionTurnId,
            kind: 'ASSISTANT_QUESTION',
          },
        });
        if (question === null) {
          return { kind: 'QUESTION_UNAVAILABLE' };
        }
        const alreadyAnswered = await transaction.advisorTurn.findFirst({
          where: {
            organizationId: write.organizationId,
            replyToAdvisorTurnId: question.id,
            kind: 'HUMAN_ANSWER',
          },
          select: { id: true },
        });
        if (alreadyAnswered !== null || !(await this.retryIsAvailable(transaction, write))) {
          return alreadyAnswered !== null
            ? { kind: 'QUESTION_UNAVAILABLE' }
            : { kind: 'RETRY_UNAVAILABLE' };
        }

        const answerTurn = await transaction.advisorTurn.create({
          data: {
            id: write.answerTurnId,
            organizationId: write.organizationId,
            projectId: write.input.projectId,
            adjudicationSessionId: write.input.adjudicationSessionId,
            sourceRequirementId: write.input.sourceRequirementId,
            kind: 'HUMAN_ANSWER',
            replyToAdvisorTurnId: write.questionTurnId,
            assistantRunId: null,
            actorPersonId: write.actorPersonId,
            actorSessionId: write.actorSessionId,
            renderedMessage: write.answer,
            messageSha256: write.answerSha256,
            outputSha256: null,
          },
        });
        await this.audit.record(transaction, {
          organizationId: write.organizationId,
          actorPersonId: write.actorPersonId,
          actorSessionId: write.actorSessionId,
          action: 'adjudication.advisor.answered',
          objectType: 'AdvisorTurn',
          objectId: answerTurn.id,
          summary: 'Recorded an exact human answer to the advisor question.',
          details: {
            adjudicationSessionId: write.input.adjudicationSessionId,
            advisorQuestionTurnId: write.questionTurnId,
            answerSha256: write.answerSha256,
          },
        });
        const run = await transaction.assistantRun.create({ data: this.runData(write) });
        await this.audit.record(transaction, {
          organizationId: write.organizationId,
          actorPersonId: write.actorPersonId,
          actorSessionId: write.actorSessionId,
          assistantRunId: run.id,
          action: 'adjudication.advisor.requested',
          objectType: 'AssistantRun',
          objectId: run.id,
          summary: `Requested an adjudication advisor proposal for requirement ${write.input.sourceRequirementId}.`,
          details: this.runAuditDetails(write),
        });
        return { kind: 'CREATED', run: summaryFor(asRow(run), 'PENDING', null) };
      });
    } catch (error) {
      if (isContextConflict(error)) {
        return { kind: 'CONTEXT_CONFLICT' };
      }
      throw error;
    }
  }

  async recordQuestion(write: AdjudicationQuestionWrite): Promise<AdjudicationAdvisorRunSummary> {
    return this.prisma.$transaction(async (transaction) => {
      const run = await transaction.assistantRun.findFirst({
        where: {
          organizationId: write.organizationId,
          id: write.assistantRunId,
          kind: 'ADJUDICATION_ADVISOR',
        },
      });
      if (run === null || run.adjudicationSessionId === null) {
        throw new Error('Adjudication advisor run disappeared before question persistence.');
      }
      const turn = await transaction.advisorTurn.create({
        data: {
          id: uuidv7(),
          organizationId: write.organizationId,
          projectId: run.projectId,
          adjudicationSessionId: run.adjudicationSessionId,
          sourceRequirementId: run.sourceRequirementId,
          kind: 'ASSISTANT_QUESTION',
          replyToAdvisorTurnId: null,
          assistantRunId: run.id,
          actorPersonId: write.actorPersonId,
          actorSessionId: write.actorSessionId,
          renderedMessage: write.output.renderedMessage,
          messageSha256: sha256(write.output.renderedMessage),
          outputSnapshot: asJson(write.output),
          outputSha256: write.outputSha256,
          citedSupportingSourceText: asJson(write.output.citedSupportingSourceText),
          assumptions: asJson(write.output.assumptions),
          uncertainty: write.output.uncertainty,
        },
      });
      await this.audit.record(transaction, {
        organizationId: write.organizationId,
        actorPersonId: write.actorPersonId,
        actorSessionId: write.actorSessionId,
        assistantRunId: run.id,
        action: 'adjudication.advisor.questioned',
        objectType: 'AdvisorTurn',
        objectId: turn.id,
        summary: 'Recorded the advisor’s focused question.',
        details: { assistantRunId: run.id, outputSha256: write.outputSha256 },
      });
      return summaryFor(asRow(run), 'QUESTIONED', null);
    });
  }

  async recordProposal(write: AdjudicationProposalWrite): Promise<AdjudicationAdvisorRunSummary> {
    return this.prisma.$transaction(async (transaction) => {
      const run = await transaction.assistantRun.findFirst({
        where: {
          organizationId: write.organizationId,
          id: write.assistantRunId,
          kind: 'ADJUDICATION_ADVISOR',
        },
      });
      if (run === null || run.adjudicationSessionId === null) {
        throw new Error('Adjudication advisor run disappeared before proposal persistence.');
      }
      const answerTurnId =
        'advisorAnswerTurnId' in (run.inputSnapshot as Row)
          ? ((run.inputSnapshot as Row)['advisorAnswerTurnId'] as string)
          : null;
      if (answerTurnId === null) {
        throw new Error('An advisor proposal run did not preserve its human answer reference.');
      }
      const proposalTurn = await transaction.advisorTurn.create({
        data: {
          id: uuidv7(),
          organizationId: write.organizationId,
          projectId: run.projectId,
          adjudicationSessionId: run.adjudicationSessionId,
          sourceRequirementId: run.sourceRequirementId,
          kind: 'ASSISTANT_PROPOSAL',
          replyToAdvisorTurnId: answerTurnId,
          assistantRunId: run.id,
          actorPersonId: write.actorPersonId,
          actorSessionId: write.actorSessionId,
          renderedMessage: write.output.renderedMessage,
          messageSha256: sha256(write.output.renderedMessage),
          outputSnapshot: asJson(write.output),
          outputSha256: write.outputSha256,
          proposedApplicability: write.output.proposedContractDisposition.applicability,
          proposedTailoringSchemeId: write.output.proposedContractDisposition.tailoringSchemeId,
          proposedTailoringCodeId: write.output.proposedContractDisposition.tailoringCodeId,
          proposedRationale: write.output.proposedContractDisposition.rationale,
          identifiedEvidenceNeeds: asJson(write.output.identifiedEvidenceNeeds),
          possibleGap: write.output.possibleGap,
          proposedClosureAction: write.output.proposedClosureAction,
          citedSupportingSourceText: asJson(write.output.citedSupportingSourceText),
          assumptions: asJson(write.output.assumptions),
          uncertainty: write.output.uncertainty,
          confidence: write.output.confidence,
          proposedWorkPackageTitle: write.output.proposedWorkPackage?.title ?? null,
          proposedWorkPackageObjective: write.output.proposedWorkPackage?.objective ?? null,
          proposedActionTitle: write.output.proposedActions[0]?.title ?? null,
          proposedActionDescription: write.output.proposedActions[0]?.description ?? null,
        },
      });
      await this.audit.record(transaction, {
        organizationId: write.organizationId,
        actorPersonId: write.actorPersonId,
        actorSessionId: write.actorSessionId,
        assistantRunId: run.id,
        action: 'adjudication.advisor.proposed',
        objectType: 'AdvisorTurn',
        objectId: proposalTurn.id,
        summary: 'Recorded a non-authoritative advisor proposal.',
        details: { assistantRunId: run.id, outputSha256: write.outputSha256 },
      });

      const workPackage = await transaction.workPackage.create({
        data: {
          id: uuidv7(),
          organizationId: write.organizationId,
          projectId: run.projectId,
          adjudicationSessionId: run.adjudicationSessionId,
          sourceRequirementId: run.sourceRequirementId,
          advisorProposalTurnId: proposalTurn.id,
          title: write.output.proposedWorkPackage.title,
          objective: write.output.proposedWorkPackage.objective,
          details: asJson(objectWithoutAuthoritative(write.output.proposedWorkPackage)),
          state: 'PROPOSED',
          createdByPersonId: write.actorPersonId,
        },
      });
      const packageId = workPackage.id;
      await this.audit.record(transaction, {
        organizationId: write.organizationId,
        actorPersonId: write.actorPersonId,
        actorSessionId: write.actorSessionId,
        assistantRunId: run.id,
        action: 'adjudication.work_package.proposed',
        objectType: 'WorkPackage',
        objectId: workPackage.id,
        summary: 'Recorded a non-authoritative proposed work package.',
        details: { advisorProposalTurnId: proposalTurn.id },
      });

      for (const proposedAction of write.output.proposedActions) {
        const action = await transaction.actionRecord.create({
          data: {
            id: uuidv7(),
            organizationId: write.organizationId,
            projectId: run.projectId,
            adjudicationSessionId: run.adjudicationSessionId,
            sourceRequirementId: run.sourceRequirementId,
            workPackageId: packageId,
            advisorProposalTurnId: proposalTurn.id,
            title: proposedAction.title,
            description: proposedAction.description,
            details: asJson(objectWithoutAuthoritative(proposedAction)),
            state: 'PROPOSED',
            createdByPersonId: write.actorPersonId,
          },
        });
        await this.audit.record(transaction, {
          organizationId: write.organizationId,
          actorPersonId: write.actorPersonId,
          actorSessionId: write.actorSessionId,
          assistantRunId: run.id,
          action: 'adjudication.action.proposed',
          objectType: 'ActionRecord',
          objectId: action.id,
          summary: 'Recorded a non-authoritative proposed action.',
          details: { advisorProposalTurnId: proposalTurn.id, workPackageId: packageId },
        });
      }
      return summaryFor(asRow(run), 'PROPOSED', null);
    });
  }

  async recordFailure(write: AdjudicationFailureWrite): Promise<AdjudicationAdvisorRunSummary> {
    return this.prisma.$transaction(async (transaction) => {
      const run = await transaction.assistantRun.findFirst({
        where: {
          organizationId: write.organizationId,
          id: write.assistantRunId,
          kind: 'ADJUDICATION_ADVISOR',
        },
      });
      if (run === null) {
        throw new Error('Adjudication advisor run disappeared before failure persistence.');
      }
      const failure = await transaction.assistantRunFailure.create({
        data: {
          id: uuidv7(),
          organizationId: write.organizationId,
          assistantRunId: run.id,
          code: write.failure.code,
          message: write.failure.message,
          occurredAt: new Date(write.failure.occurredAt),
        },
      });
      await this.audit.record(transaction, {
        organizationId: write.organizationId,
        actorPersonId: write.actorPersonId,
        actorSessionId: write.actorSessionId,
        assistantRunId: run.id,
        action: 'adjudication.advisor.failed',
        objectType: 'AssistantRunFailure',
        objectId: failure.id,
        summary: 'Recorded a visible adjudication advisor failure.',
        details: { assistantRunId: run.id, code: write.failure.code },
      });
      return summaryFor(asRow(run), 'FAILED', failureFor(asRow(failure)));
    });
  }

  async recordJudgments(write: AdjudicationJudgmentWrite): Promise<AdjudicationJudgmentResult> {
    return this.prisma.$transaction(async (transaction) => {
      const command = write.request;
      // The client submits the three current immutable IDs it reviewed. Hold
      // the session row while comparing them and writing successors so a
      // concurrent human submission becomes a visible 409 instead of a
      // last-writer-wins overwrite (or duplicate acceptance audit).
      if (
        !(await this.lockSessionCell(transaction, {
          organizationId: write.organizationId,
          projectId: command.projectId,
          adjudicationSessionId: command.adjudicationSessionId,
          sourceRequirementId: command.sourceRequirementId,
        }))
      ) {
        return { kind: 'NOT_FOUND' };
      }
      const session = await transaction.adjudicationSession.findFirst({
        where: {
          organizationId: write.organizationId,
          projectId: command.projectId,
          id: command.adjudicationSessionId,
          sourceRequirementId: command.sourceRequirementId,
          state: 'IN_REVIEW',
        },
      });
      if (session === null) {
        return { kind: 'NOT_FOUND' };
      }
      const proposalTurn = await transaction.advisorTurn.findFirst({
        where: {
          organizationId: write.organizationId,
          projectId: command.projectId,
          adjudicationSessionId: command.adjudicationSessionId,
          sourceRequirementId: command.sourceRequirementId,
          id: command.advisorProposalTurnId,
          kind: 'ASSISTANT_PROPOSAL',
        },
      });
      if (proposalTurn === null) {
        return { kind: 'PROPOSAL_UNAVAILABLE' };
      }

      const currentRows = await transaction.requirementJudgment.findMany({
        where: {
          organizationId: write.organizationId,
          projectId: command.projectId,
          adjudicationSessionId: command.adjudicationSessionId,
          sourceRequirementId: command.sourceRequirementId,
          supersededAt: null,
        },
        select: { id: true, dimension: true },
      });
      const currentByDimension = new Map(currentRows.map((row) => [row.dimension, row]));
      const expected = command.expectedCurrentJudgmentIds;
      if (
        (currentByDimension.get('CONTRACT_DISPOSITION')?.id ?? null) !==
          expected.contractDisposition ||
        (currentByDimension.get('EXECUTION_READINESS')?.id ?? null) !==
          expected.executionReadiness ||
        (currentByDimension.get('RESPONSIBILITY_AUTHORITY')?.id ?? null) !==
          expected.responsibilityAuthority
      ) {
        return { kind: 'PREDECESSOR_CONFLICT' };
      }

      const now = new Date();
      const actionIds = command.executionReadiness.openActionRecordIds;
      const proposedActions =
        actionIds.length === 0
          ? []
          : await transaction.actionRecord.findMany({
              where: {
                organizationId: write.organizationId,
                projectId: command.projectId,
                adjudicationSessionId: command.adjudicationSessionId,
                sourceRequirementId: command.sourceRequirementId,
                // An action is evidence of the immutable proposal that
                // created it.  A later advisor proposal may coexist in the
                // same session, but it must never accept or audit an older
                // proposal's action under the newer run's provenance.
                advisorProposalTurnId: command.advisorProposalTurnId,
                id: { in: actionIds },
                // A later edit may retain an action that has already been
                // confirmed against its durable WorkItem link. It remains an
                // open readiness fact until CLOSED, but must not receive a
                // second acceptance transition below.
                state: { in: ['PROPOSED', 'ACCEPTED', 'CONFIRMED'] },
              },
            });
      if (proposedActions.length !== actionIds.length) {
        return { kind: 'ACTION_UNAVAILABLE' };
      }

      // A later human edit may retain an action already accepted or confirmed
      // by an earlier judgment. Preserve it as an open fact, but do not
      // manufacture a second acceptance transition or audit event for it.
      const actionsToAccept = proposedActions.filter((action) => action.state === 'PROPOSED');
      const packageIds = [
        ...new Set(
          actionsToAccept
            .map((action) => action.workPackageId)
            .filter((workPackageId): workPackageId is string => workPackageId !== null),
        ),
      ];
      if (packageIds.length > 0) {
        await transaction.workPackage.updateMany({
          where: {
            organizationId: write.organizationId,
            projectId: command.projectId,
            id: { in: packageIds },
            state: 'PROPOSED',
          },
          data: { state: 'ACCEPTED', acceptedByPersonId: write.actorPersonId, acceptedAt: now },
        });
        for (const workPackageId of packageIds) {
          await this.audit.record(transaction, {
            organizationId: write.organizationId,
            actorPersonId: write.actorPersonId,
            actorSessionId: write.actorSessionId,
            assistantRunId: proposalTurn.assistantRunId,
            action: 'adjudication.work_package.accepted',
            objectType: 'WorkPackage',
            objectId: workPackageId,
            summary: 'Accepted a proposed work package while recording an authoritative judgment.',
            details: { adjudicationSessionId: command.adjudicationSessionId },
          });
        }
      }
      if (actionsToAccept.length > 0) {
        await transaction.actionRecord.updateMany({
          where: {
            organizationId: write.organizationId,
            projectId: command.projectId,
            id: { in: actionsToAccept.map((action) => action.id) },
            state: 'PROPOSED',
          },
          data: { state: 'ACCEPTED', acceptedByPersonId: write.actorPersonId, acceptedAt: now },
        });
        for (const action of actionsToAccept) {
          await this.audit.record(transaction, {
            organizationId: write.organizationId,
            actorPersonId: write.actorPersonId,
            actorSessionId: write.actorSessionId,
            assistantRunId: proposalTurn.assistantRunId,
            action: 'adjudication.action.accepted',
            objectType: 'ActionRecord',
            objectId: action.id,
            summary: 'Accepted a proposed action while recording an authoritative judgment.',
            details: { adjudicationSessionId: command.adjudicationSessionId },
          });
        }
      }

      const inputs = [
        {
          dimension: 'CONTRACT_DISPOSITION' as const,
          value: command.contractDisposition,
          applicability: command.contractDisposition.applicability,
          tailoringSchemeId: command.contractDisposition.tailoringSchemeId,
          tailoringCodeId: command.contractDisposition.tailoringCodeId,
          rationale: command.contractDisposition.rationale,
          scopeBasisClaimId: command.contractDisposition.scopeBasisSessionClaimId,
          notYetDueTrigger: null,
          actionRecordId: null,
          accountableActor: null,
          responsibilityRationale: null,
        },
        {
          dimension: 'EXECUTION_READINESS' as const,
          value: command.executionReadiness,
          applicability: null,
          tailoringSchemeId: null,
          tailoringCodeId: null,
          rationale: null,
          scopeBasisClaimId: null,
          notYetDueTrigger: command.executionReadiness.lifecycleTrigger?.description ?? null,
          actionRecordId: actionIds[0] ?? null,
          accountableActor: null,
          responsibilityRationale: null,
        },
        {
          dimension: 'RESPONSIBILITY_AUTHORITY' as const,
          value: command.responsibilityAuthority,
          applicability: null,
          tailoringSchemeId: null,
          tailoringCodeId: null,
          rationale: null,
          scopeBasisClaimId: null,
          notYetDueTrigger: null,
          actionRecordId: null,
          accountableActor: command.responsibilityAuthority.obligatedActor,
          responsibilityRationale: command.responsibilityAuthority.decisionAuthority,
        },
      ];

      const created: RequirementJudgment[] = [];
      for (const input of inputs) {
        const prior = currentByDimension.get(input.dimension) ?? null;
        if (prior !== null) {
          await transaction.requirementJudgment.update({
            where: { id: prior.id },
            data: { supersededAt: now },
          });
        }
        const judgment = await transaction.requirementJudgment.create({
          data: {
            id: uuidv7(),
            organizationId: write.organizationId,
            projectId: command.projectId,
            adjudicationSessionId: command.adjudicationSessionId,
            sourceRequirementId: command.sourceRequirementId,
            dimension: input.dimension,
            advisorProposalTurnId: command.advisorProposalTurnId,
            value: asJson(input.value),
            applicability: input.applicability,
            tailoringSchemeId: input.tailoringSchemeId,
            tailoringCodeId: input.tailoringCodeId,
            rationale: input.rationale,
            scopeBasisClaimId: input.scopeBasisClaimId,
            notYetDueTrigger: input.notYetDueTrigger,
            actionRecordId: input.actionRecordId,
            accountableActor: input.accountableActor,
            responsibilityRationale: input.responsibilityRationale,
            acceptedByPersonId: write.actorPersonId,
            acceptedSessionId: write.actorSessionId,
            acceptedAt: now,
            supersedesJudgmentId: prior?.id ?? null,
          },
        });

        const dependencyClaimIds =
          input.dimension === 'CONTRACT_DISPOSITION'
            ? input.scopeBasisClaimId === null
              ? []
              : [input.scopeBasisClaimId]
            : input.dimension === 'EXECUTION_READINESS'
              ? command.executionReadiness.basisSessionClaimIds
              : command.responsibilityAuthority.basisSessionClaimIds;
        for (const sessionClaimId of new Set(dependencyClaimIds)) {
          await transaction.adjudicationClaimDependency.create({
            data: {
              id: uuidv7(),
              organizationId: write.organizationId,
              projectId: command.projectId,
              adjudicationSessionId: command.adjudicationSessionId,
              sourceRequirementId: command.sourceRequirementId,
              sessionClaimId,
              dependencyKind: 'REQUIREMENT_JUDGMENT',
              requirementJudgmentId: judgment.id,
              actionRecordId: null,
              createdByPersonId: write.actorPersonId,
              createdSessionId: write.actorSessionId,
            },
          });
        }
        await this.audit.record(transaction, {
          organizationId: write.organizationId,
          actorPersonId: write.actorPersonId,
          actorSessionId: write.actorSessionId,
          assistantRunId: proposalTurn.assistantRunId,
          action: 'adjudication.judgment.accepted',
          objectType: 'RequirementJudgment',
          objectId: judgment.id,
          summary: `Recorded the authoritative ${input.dimension} judgment.`,
          details: {
            adjudicationSessionId: command.adjudicationSessionId,
            advisorProposalTurnId: command.advisorProposalTurnId,
            dimension: input.dimension,
            supersedesRequirementJudgmentId: prior?.id ?? null,
          },
        });
        created.push(mapJudgment(asRow(judgment)));
      }

      // Readiness basis claims also govern the open actions that the same
      // human acceptance retained.  A later claim supersession therefore
      // surfaces both the readiness judgment and each affected action.
      const actionDependencyClaimIds = new Set(command.executionReadiness.basisSessionClaimIds);
      const existingActionDependencies =
        actionDependencyClaimIds.size === 0 || proposedActions.length === 0
          ? []
          : await transaction.adjudicationClaimDependency.findMany({
              where: {
                organizationId: write.organizationId,
                dependencyKind: 'ACTION_RECORD',
                actionRecordId: { in: proposedActions.map((action) => action.id) },
                sessionClaimId: { in: [...actionDependencyClaimIds] },
              },
              select: { actionRecordId: true, sessionClaimId: true },
            });
      const existingActionDependencyKeys = new Set(
        existingActionDependencies.map(
          (dependency) => `${dependency.actionRecordId}:${dependency.sessionClaimId}`,
        ),
      );
      for (const action of proposedActions) {
        for (const sessionClaimId of actionDependencyClaimIds) {
          if (existingActionDependencyKeys.has(`${action.id}:${sessionClaimId}`)) {
            continue;
          }
          await transaction.adjudicationClaimDependency.create({
            data: {
              id: uuidv7(),
              organizationId: write.organizationId,
              projectId: command.projectId,
              adjudicationSessionId: command.adjudicationSessionId,
              sourceRequirementId: command.sourceRequirementId,
              sessionClaimId,
              dependencyKind: 'ACTION_RECORD',
              requirementJudgmentId: null,
              actionRecordId: action.id,
              createdByPersonId: write.actorPersonId,
              createdSessionId: write.actorSessionId,
            },
          });
        }
      }

      return {
        kind: 'RECORDED',
        judgments: CurrentRequirementJudgmentsSchema.parse({
          contractDisposition:
            created.find((judgment) => judgment.dimension === 'CONTRACT_DISPOSITION') ?? null,
          executionReadiness:
            created.find((judgment) => judgment.dimension === 'EXECUTION_READINESS') ?? null,
          responsibilityAuthority:
            created.find((judgment) => judgment.dimension === 'RESPONSIBILITY_AUTHORITY') ?? null,
        }),
        actions: proposedActions.map((action) => mapAction(asRow(action), null)),
      };
    });
  }

  async confirmAction(
    write: AdjudicationActionConfirmationWrite,
  ): Promise<AdjudicationActionConfirmationResult> {
    return this.prisma.$transaction(async (transaction) => {
      const action = await transaction.actionRecord.findFirst({
        where: {
          organizationId: write.organizationId,
          projectId: write.projectId,
          adjudicationSessionId: write.adjudicationSessionId,
          id: write.actionRecordId,
        },
      });
      if (action === null) {
        return { kind: 'NOT_FOUND' };
      }
      if (action.state !== 'ACCEPTED') {
        return { kind: 'NOT_ACCEPTED' };
      }
      const workItem = await transaction.workItem.findFirst({
        where: {
          organizationId: write.organizationId,
          projectId: write.projectId,
          id: write.workItemId,
        },
        select: { id: true },
      });
      if (workItem === null) {
        return { kind: 'WORK_ITEM_UNAVAILABLE' };
      }
      const proposalTurn = await transaction.advisorTurn.findFirst({
        where: {
          organizationId: write.organizationId,
          projectId: write.projectId,
          adjudicationSessionId: write.adjudicationSessionId,
          sourceRequirementId: action.sourceRequirementId,
          id: action.advisorProposalTurnId,
          kind: 'ASSISTANT_PROPOSAL',
        },
        select: { assistantRunId: true },
      });
      if (proposalTurn === null || proposalTurn.assistantRunId === null) {
        throw new Error('The accepted action lost its immutable advisor-run provenance.');
      }
      const now = new Date();
      const updated = await transaction.actionRecord.update({
        where: { id: action.id },
        data: {
          state: 'CONFIRMED',
          confirmedByPersonId: write.actorPersonId,
          confirmedAt: now,
          workItemId: workItem.id,
        },
      });
      const link = await transaction.actionRecordConfirmationLink.create({
        data: {
          id: uuidv7(),
          organizationId: write.organizationId,
          projectId: write.projectId,
          adjudicationSessionId: write.adjudicationSessionId,
          actionRecordId: action.id,
          workItemId: workItem.id,
          confirmedByPersonId: write.actorPersonId,
          confirmedAt: now,
        },
      });
      if (action.workPackageId !== null) {
        await transaction.workPackage.updateMany({
          where: {
            organizationId: write.organizationId,
            projectId: write.projectId,
            id: action.workPackageId,
            state: 'ACCEPTED',
          },
          data: {
            state: 'CONFIRMED',
            confirmedByPersonId: write.actorPersonId,
            confirmedAt: now,
          },
        });
        await this.audit.record(transaction, {
          organizationId: write.organizationId,
          actorPersonId: write.actorPersonId,
          actorSessionId: write.actorSessionId,
          assistantRunId: proposalTurn.assistantRunId,
          action: 'adjudication.work_package.confirmed',
          objectType: 'WorkPackage',
          objectId: action.workPackageId,
          summary: 'Confirmed a work package through its linked existing work item.',
          details: { actionRecordId: action.id, workItemId: workItem.id },
        });
      }
      await this.audit.record(transaction, {
        organizationId: write.organizationId,
        actorPersonId: write.actorPersonId,
        actorSessionId: write.actorSessionId,
        assistantRunId: proposalTurn.assistantRunId,
        action: 'adjudication.action.confirmed',
        objectType: 'ActionRecord',
        objectId: action.id,
        summary: 'Confirmed an action link to an existing work item.',
        details: { workItemId: workItem.id, confirmationLinkId: link.id },
      });
      return { kind: 'CONFIRMED', action: mapAction(asRow(updated), asRow(link)) };
    });
  }

  private async loadFreezeContext(
    transaction: Prisma.TransactionClient,
    organizationId: string,
    projectId: string,
    adjudicationSessionId: string,
  ): Promise<FreezeContext | null> {
    const session = await transaction.adjudicationSession.findFirst({
      where: { organizationId, projectId, id: adjudicationSessionId },
    });
    if (session === null) {
      return null;
    }
    const [membership, claims, judgments, workPackages, actions, dependencies, flags, resolutions] =
      await Promise.all([
        transaction.adjudicationSessionRequirement.findMany({
          where: { organizationId, projectId, adjudicationSessionId },
          orderBy: [{ ordinal: 'asc' }, { id: 'asc' }],
        }),
        transaction.sessionClaim.findMany({
          where: { organizationId, projectId, adjudicationSessionId },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        }),
        transaction.requirementJudgment.findMany({
          where: { organizationId, projectId, adjudicationSessionId },
          orderBy: [
            { sourceRequirementId: 'asc' },
            { dimension: 'asc' },
            { createdAt: 'asc' },
            { id: 'asc' },
          ],
        }),
        transaction.workPackage.findMany({
          where: { organizationId, projectId, adjudicationSessionId },
          orderBy: [{ sourceRequirementId: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        }),
        transaction.actionRecord.findMany({
          where: { organizationId, projectId, adjudicationSessionId },
          orderBy: [{ sourceRequirementId: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        }),
        transaction.adjudicationClaimDependency.findMany({
          where: { organizationId, projectId, adjudicationSessionId },
          orderBy: [{ sourceRequirementId: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        }),
        transaction.adjudicationStalenessFlag.findMany({
          where: { organizationId, projectId, adjudicationSessionId },
          orderBy: [{ openedAt: 'asc' }, { id: 'asc' }],
        }),
        transaction.adjudicationStalenessResolution.findMany({
          where: { organizationId, projectId, adjudicationSessionId },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        }),
      ]);
    return {
      session: asRow(session),
      membership: asRows(membership),
      claims: asRows(claims),
      judgments: asRows(judgments),
      workPackages: asRows(workPackages),
      actions: asRows(actions),
      dependencies: asRows(dependencies),
      flags: asRows(flags),
      resolutions: asRows(resolutions),
    };
  }

  private freezePreviewFromContext(context: FreezeContext): AdjudicationFreezePreview {
    const failures: AdjudicationFreezeGateFailure[] = [];
    const sessionId = String(context.session['id']);
    const projectId = String(context.session['projectId']);
    const state = String(context.session['state']);
    if (state === 'FROZEN') {
      failures.push({
        code: 'ALREADY_FROZEN',
        sourceRequirementId: null,
        dimension: null,
        actionRecordId: null,
        message: 'This adjudication session is already frozen.',
      });
    } else if (state !== 'IN_REVIEW') {
      failures.push({
        code: 'SESSION_NOT_IN_REVIEW',
        sourceRequirementId: null,
        dimension: null,
        actionRecordId: null,
        message: 'The session must be IN_REVIEW before it can be frozen.',
      });
    }

    const members = context.membership;
    if (members.length === 0) {
      failures.push({
        code: 'NO_MEMBERSHIP',
        sourceRequirementId: null,
        dimension: null,
        actionRecordId: null,
        message: 'The session has no immutable requirement membership.',
      });
    }

    const currentJudgments = context.judgments.filter((row) => row['supersededAt'] === null);
    const currentByRequirementDimension = new Map<string, Row>();
    for (const judgment of currentJudgments) {
      currentByRequirementDimension.set(
        `${String(judgment['sourceRequirementId'])}:${String(judgment['dimension'])}`,
        judgment,
      );
    }
    const dimensions = [
      'CONTRACT_DISPOSITION',
      'EXECUTION_READINESS',
      'RESPONSIBILITY_AUTHORITY',
    ] as const;
    for (const member of members) {
      const sourceRequirementId = String(member['sourceRequirementId']);
      for (const dimension of dimensions) {
        if (!currentByRequirementDimension.has(`${sourceRequirementId}:${dimension}`)) {
          failures.push({
            code: 'MISSING_JUDGMENT',
            sourceRequirementId,
            dimension,
            actionRecordId: null,
            message: `A current ${dimension} judgment is required for this requirement.`,
          });
        }
      }
    }

    const resolvedFlagIds = new Set(
      context.resolutions.map((row) => String(row['stalenessFlagId'])),
    );
    const unresolvedFlags = context.flags.filter(
      (flag) => !resolvedFlagIds.has(String(flag['id'])),
    );
    for (const flag of unresolvedFlags) {
      failures.push({
        code: 'UNRESOLVED_STALENESS',
        sourceRequirementId: String(flag['sourceRequirementId']),
        dimension: null,
        actionRecordId: null,
        message: 'A depended-on claim changed and still requires human review.',
      });
    }

    const activeActions = context.actions.filter(
      (action) =>
        action['supersededAt'] === null &&
        !['CLOSED', 'SUPERSEDED'].includes(String(action['state'])),
    );
    const actionById = new Map(activeActions.map((action) => [String(action['id']), action]));
    for (const action of activeActions) {
      if (String(action['state']) !== 'CONFIRMED') {
        failures.push({
          code: 'UNCONFIRMED_ACTION',
          sourceRequirementId: String(action['sourceRequirementId']),
          dimension: 'EXECUTION_READINESS',
          actionRecordId: String(action['id']),
          message: 'Every active action must be human-confirmed against an existing WorkItem.',
        });
      }
    }
    for (const member of members) {
      const sourceRequirementId = String(member['sourceRequirementId']);
      const readiness = currentByRequirementDimension.get(
        `${sourceRequirementId}:EXECUTION_READINESS`,
      );
      if (readiness === undefined) {
        continue;
      }
      const value = asRow(readiness['value']);
      const openActionIds = Array.isArray(value['openActionRecordIds'])
        ? value['openActionRecordIds'].map(String)
        : [];
      for (const actionId of openActionIds) {
        const action = actionById.get(actionId);
        if (action === undefined || String(action['sourceRequirementId']) !== sourceRequirementId) {
          failures.push({
            code: 'ORPHAN_ACTION',
            sourceRequirementId,
            dimension: 'EXECUTION_READINESS',
            actionRecordId: actionId,
            message: 'The readiness judgment references an action outside this requirement.',
          });
        }
      }
    }

    return AdjudicationFreezePreviewSchema.parse({
      projectId,
      adjudicationSessionId: sessionId,
      eligible: failures.length === 0,
      membershipCount: members.length,
      currentJudgmentCount: currentJudgments.length,
      unresolvedStalenessCount: unresolvedFlags.length,
      openActionCount: activeActions.length,
      failures,
    });
  }

  private buildFreezeSnapshot(context: FreezeContext): {
    bytes: Buffer;
    sha256: string;
    artifacts: readonly {
      kind:
        | 'CONTRACT_DISPOSITION'
        | 'READINESS_ROADMAP'
        | 'IMPLEMENTATION_GUIDE'
        | 'RECONCILIATION_REPORT';
      bytes: Buffer;
      sha256: string;
    }[];
  } {
    const row = (value: Row, fields: readonly string[]) =>
      Object.fromEntries(
        fields.map((field) => {
          const raw = value[field];
          if (raw instanceof Date) {
            return [field, raw.toISOString()];
          }
          return [field, raw === undefined ? null : raw];
        }),
      );
    const snapshotValue = {
      schemaVersion: 'forgeops-adjudication-freeze/v1',
      session: row(context.session, [
        'id',
        'organizationId',
        'programId',
        'projectId',
        'requirementSetId',
        'sourceDocumentRevisionId',
        'sourceRequirementId',
        'engagementPackRevisionId',
        'tailoringSchemeId',
        'state',
        'createdByPersonId',
        'createdSessionId',
        'createdAt',
        'updatedAt',
        'frozenByPersonId',
        'frozenAt',
        'supersededAt',
      ]),
      membership: context.membership.map((value) =>
        row(value, [
          'id',
          'organizationId',
          'projectId',
          'adjudicationSessionId',
          'ordinal',
          'requirementSetId',
          'sourceDocumentRevisionId',
          'sourceRequirementId',
          'engagementPackRevisionId',
          'baselineSha256',
          'createdByPersonId',
          'createdSessionId',
          'createdAt',
        ]),
      ),
      claims: context.claims.map((value) =>
        row(value, [
          'id',
          'sourceRequirementId',
          'logicalId',
          'kind',
          'statement',
          'structuredValue',
          'sourceLabel',
          'sourceDocumentRevisionId',
          'evidenceDocumentRevisionId',
          'confidence',
          'approvalState',
          'ownerPersonId',
          'effectiveAt',
          'approvedByPersonId',
          'approvedAt',
          'createdByPersonId',
          'createdSessionId',
          'supersedesClaimId',
          'supersededAt',
          'createdAt',
        ]),
      ),
      judgments: context.judgments.map((value) =>
        row(value, [
          'id',
          'sourceRequirementId',
          'dimension',
          'advisorProposalTurnId',
          'value',
          'applicability',
          'tailoringSchemeId',
          'tailoringCodeId',
          'rationale',
          'scopeBasisClaimId',
          'notYetDueTrigger',
          'actionRecordId',
          'accountableActor',
          'responsibilityRationale',
          'acceptedByPersonId',
          'acceptedSessionId',
          'acceptedAt',
          'supersedesJudgmentId',
          'supersededAt',
          'createdAt',
        ]),
      ),
      workPackages: context.workPackages.map((value) =>
        row(value, [
          'id',
          'sourceRequirementId',
          'advisorProposalTurnId',
          'title',
          'objective',
          'details',
          'state',
          'createdByPersonId',
          'acceptedByPersonId',
          'acceptedAt',
          'confirmedByPersonId',
          'confirmedAt',
          'createdAt',
        ]),
      ),
      actions: context.actions.map((value) =>
        row(value, [
          'id',
          'sourceRequirementId',
          'workPackageId',
          'advisorProposalTurnId',
          'title',
          'description',
          'details',
          'state',
          'createdByPersonId',
          'acceptedByPersonId',
          'acceptedAt',
          'confirmedByPersonId',
          'confirmedAt',
          'workItemId',
          'supersededAt',
          'createdAt',
        ]),
      ),
      dependencies: context.dependencies.map((value) =>
        row(value, [
          'id',
          'sourceRequirementId',
          'sessionClaimId',
          'dependencyKind',
          'requirementJudgmentId',
          'actionRecordId',
          'createdByPersonId',
          'createdSessionId',
          'createdAt',
        ]),
      ),
      staleness: {
        flags: context.flags.map((value) =>
          row(value, [
            'id',
            'sourceRequirementId',
            'dependencyId',
            'supersededClaimId',
            'successorClaimId',
            'openedAt',
          ]),
        ),
        resolutions: context.resolutions.map((value) =>
          row(value, [
            'id',
            'sourceRequirementId',
            'stalenessFlagId',
            'resolutionKind',
            'rationale',
            'resolvedByPersonId',
            'resolvedSessionId',
            'createdAt',
          ]),
        ),
      },
    };
    const bytesValue = Buffer.from(canonicalJson(snapshotValue), 'utf8');
    const snapshotSha = createHash('sha256').update(bytesValue).digest('hex');
    const artifactValue = (
      kind:
        | 'CONTRACT_DISPOSITION'
        | 'READINESS_ROADMAP'
        | 'IMPLEMENTATION_GUIDE'
        | 'RECONCILIATION_REPORT',
      body: unknown,
    ) => {
      const value = {
        schemaVersion: 'forgeops-adjudication-artifact/v1',
        kind,
        sourceSnapshotSha256: snapshotSha,
        generatedFrom: 'immutable-snapshot',
        body,
      };
      const artifactBytes = Buffer.from(canonicalJson(value), 'utf8');
      return {
        kind,
        bytes: artifactBytes,
        sha256: createHash('sha256').update(artifactBytes).digest('hex'),
      };
    };
    return {
      bytes: bytesValue,
      sha256: snapshotSha,
      artifacts: [
        artifactValue('CONTRACT_DISPOSITION', {
          membership: snapshotValue.membership,
          judgments: snapshotValue.judgments,
        }),
        artifactValue('READINESS_ROADMAP', {
          membership: snapshotValue.membership,
          workPackages: snapshotValue.workPackages,
          actions: snapshotValue.actions,
        }),
        artifactValue('IMPLEMENTATION_GUIDE', {
          membership: snapshotValue.membership,
          claims: snapshotValue.claims,
          judgments: snapshotValue.judgments,
        }),
        artifactValue('RECONCILIATION_REPORT', {
          counts: {
            membership: snapshotValue.membership.length,
            claims: snapshotValue.claims.length,
            judgments: snapshotValue.judgments.length,
            workPackages: snapshotValue.workPackages.length,
            actions: snapshotValue.actions.length,
            dependencies: snapshotValue.dependencies.length,
            stalenessFlags: snapshotValue.staleness.flags.length,
            stalenessResolutions: snapshotValue.staleness.resolutions.length,
          },
          staleness: snapshotValue.staleness,
        }),
      ],
    };
  }

  private async findFreezeInTransaction(
    transaction: Prisma.TransactionClient | PrismaService,
    organizationId: string,
    projectId: string,
    adjudicationSessionId: string,
  ): Promise<AdjudicationFreeze | null> {
    const row = await transaction.adjudicationFreeze.findFirst({
      where: { organizationId, projectId, adjudicationSessionId },
    });
    if (row === null) {
      return null;
    }
    const artifacts = await transaction.adjudicationFreezeArtifact.findMany({
      where: { organizationId, projectId, adjudicationFreezeId: row.id },
    });
    return mapFreeze(asRow(row), asRows(artifacts));
  }

  private runData(write: AdjudicationRunCreate) {
    return {
      id: write.id,
      organizationId: write.organizationId,
      kind: 'ADJUDICATION_ADVISOR' as const,
      programId: write.input.programId,
      projectId: write.input.projectId,
      requirementSetId: write.input.requirementSetId,
      sourceRequirementId: write.input.sourceRequirementId,
      tailoringSchemeId: write.input.tailoringScheme.id,
      adjudicationSessionId: write.input.adjudicationSessionId,
      inputAssessmentId: write.input.currentAssessment?.id ?? null,
      retryOfAssistantRunId: write.retryOfAssistantRunId,
      actorPersonId: write.actorPersonId,
      actorSessionId: write.actorSessionId,
      model: write.model,
      reasoningLevel: write.reasoningLevel,
      promptTemplateVersion: write.promptTemplateVersion,
      inputSnapshot: asJson(write.input),
      inputSha256: write.inputSha256,
      requestedAt: write.requestedAt,
    };
  }

  private runAuditDetails(write: AdjudicationRunCreate): Record<string, unknown> {
    return {
      adjudicationSessionId: write.input.adjudicationSessionId,
      projectId: write.input.projectId,
      requirementSetId: write.input.requirementSetId,
      sourceRequirementId: write.input.sourceRequirementId,
      model: write.model,
      reasoningLevel: write.reasoningLevel,
      promptTemplateVersion: write.promptTemplateVersion,
      inputSha256: write.inputSha256,
      retryOfAssistantRunId: write.retryOfAssistantRunId,
    };
  }

  /**
   * Serializes short public-write transitions on the immutable session parent.
   * It is deliberately acquired and released inside the persistence
   * transaction; model-provider calls never inherit this lock or a database
   * transaction.
   */
  private async lockSession(
    transaction: Prisma.TransactionClient,
    session: {
      organizationId: string;
      projectId: string;
      adjudicationSessionId: string;
    },
  ): Promise<boolean> {
    const rows = await transaction.$queryRaw<{ id: string }[]>`
      SELECT "adjudication_session_id" AS "id"
        FROM "adjudication_sessions"
       WHERE "organization_id" = ${session.organizationId}
         AND "project_id" = ${session.projectId}
         AND "adjudication_session_id" = ${session.adjudicationSessionId}
       FOR UPDATE
    `;
    return rows.length === 1;
  }

  private async lockSessionCell(
    transaction: Prisma.TransactionClient,
    cell: {
      organizationId: string;
      projectId: string;
      adjudicationSessionId: string;
      sourceRequirementId: string;
    },
  ): Promise<boolean> {
    const rows = await transaction.$queryRaw<{ id: string }[]>`
      SELECT "adjudication_session_id" AS "id"
        FROM "adjudication_sessions"
       WHERE "organization_id" = ${cell.organizationId}
         AND "project_id" = ${cell.projectId}
         AND "adjudication_session_id" = ${cell.adjudicationSessionId}
         AND "source_requirement_id" = ${cell.sourceRequirementId}
       FOR UPDATE
    `;
    return rows.length === 1;
  }

  /**
   * An AssistantRun with no terminal child is a durable pre-provider
   * reservation. The session-row lock held by the caller makes this an
   * admission check rather than a best-effort read: a concurrent request sees
   * the committed reservation before it can call Terra. A failed or abandoned
   * run is intentionally terminal, so its explicit retry remains possible.
   */
  private async recoverAbandonedAdvisorRuns(
    transaction: Prisma.TransactionClient,
    cell: {
      organizationId: string;
      projectId: string;
      adjudicationSessionId: string;
      sourceRequirementId: string;
    },
    now: Date,
  ): Promise<void> {
    const leaseExpiredBefore = new Date(now.getTime() - ADJUDICATION_ADVISOR_RUN_LEASE_MS);
    const abandonedRuns = await transaction.$queryRaw<
      {
        id: string;
        actorPersonId: string;
        actorSessionId: string | null;
        requestedAt: Date;
      }[]
    >`
      SELECT run."assistant_run_id" AS "id",
             run."actor_person_id" AS "actorPersonId",
             run."actor_session_id" AS "actorSessionId",
             run."requested_at" AS "requestedAt"
        FROM "assistant_runs" run
       WHERE run."organization_id" = ${cell.organizationId}
         AND run."project_id" = ${cell.projectId}
         AND run."adjudication_session_id" = ${cell.adjudicationSessionId}
         AND run."source_requirement_id" = ${cell.sourceRequirementId}
         AND run."kind" = 'ADJUDICATION_ADVISOR'
         AND run."requested_at" < ${leaseExpiredBefore}
         AND NOT EXISTS (
               SELECT 1
                 FROM "assistant_run_failures" failure
                WHERE failure."organization_id" = run."organization_id"
                  AND failure."assistant_run_id" = run."assistant_run_id"
             )
         AND NOT EXISTS (
               SELECT 1
                 FROM "advisor_turns" terminal
                WHERE terminal."organization_id" = run."organization_id"
                  AND terminal."assistant_run_id" = run."assistant_run_id"
             )
       FOR UPDATE OF run
    `;

    for (const run of abandonedRuns) {
      const failure = await transaction.assistantRunFailure.create({
        data: {
          id: uuidv7(),
          organizationId: cell.organizationId,
          assistantRunId: run.id,
          code: 'ABANDONED',
          message: ABANDONED_ADVISOR_RUN_MESSAGE,
          occurredAt: now,
        },
      });
      await this.audit.record(transaction, {
        organizationId: cell.organizationId,
        actorPersonId: run.actorPersonId,
        actorSessionId: run.actorSessionId,
        assistantRunId: run.id,
        action: 'adjudication.advisor.failed',
        objectType: 'AssistantRunFailure',
        objectId: failure.id,
        summary: 'Recovered an abandoned adjudication advisor run after its lease expired.',
        details: {
          assistantRunId: run.id,
          code: 'ABANDONED',
          requestedAt: run.requestedAt.toISOString(),
          recoveredAt: now.toISOString(),
          leaseMilliseconds: ADJUDICATION_ADVISOR_RUN_LEASE_MS,
        },
      });
    }
  }

  private async hasPendingAdvisorRun(
    transaction: Prisma.TransactionClient,
    cell: {
      organizationId: string;
      projectId: string;
      adjudicationSessionId: string;
      sourceRequirementId: string;
    },
  ): Promise<boolean> {
    const rows = await transaction.$queryRaw<{ active: boolean }[]>`
      SELECT EXISTS (
        SELECT 1
          FROM "assistant_runs" run
         WHERE run."organization_id" = ${cell.organizationId}
           AND run."project_id" = ${cell.projectId}
           AND run."adjudication_session_id" = ${cell.adjudicationSessionId}
           AND run."source_requirement_id" = ${cell.sourceRequirementId}
           AND run."kind" = 'ADJUDICATION_ADVISOR'
           AND NOT EXISTS (
             SELECT 1
               FROM "assistant_run_failures" failure
              WHERE failure."organization_id" = run."organization_id"
                AND failure."assistant_run_id" = run."assistant_run_id"
           )
           AND NOT EXISTS (
             SELECT 1
               FROM "advisor_turns" terminal
              WHERE terminal."organization_id" = run."organization_id"
                AND terminal."assistant_run_id" = run."assistant_run_id"
           )
      ) AS "active"
    `;
    return rows[0]?.active === true;
  }

  /**
   * A focused question may only start a new cycle once the preceding question
   * has its one human answer and that answer has its one proposal. Pending
   * runs are checked separately so proposal retries remain possible after a
   * visible failure.
   */
  private async hasActiveAdvisorCycle(
    transaction: Prisma.TransactionClient,
    cell: {
      organizationId: string;
      projectId: string;
      adjudicationSessionId: string;
      sourceRequirementId: string;
    },
  ): Promise<boolean> {
    const rows = await transaction.$queryRaw<{ active: boolean }[]>`
      SELECT (
        EXISTS (
          SELECT 1
            FROM "advisor_turns" question
           WHERE question."organization_id" = ${cell.organizationId}
             AND question."project_id" = ${cell.projectId}
             AND question."adjudication_session_id" = ${cell.adjudicationSessionId}
             AND question."source_requirement_id" = ${cell.sourceRequirementId}
             AND question."kind" = 'ASSISTANT_QUESTION'
             AND NOT EXISTS (
               SELECT 1
                 FROM "advisor_turns" answer
                WHERE answer."organization_id" = question."organization_id"
                  AND answer."reply_to_advisor_turn_id" = question."advisor_turn_id"
                  AND answer."kind" = 'HUMAN_ANSWER'
             )
        ) OR EXISTS (
          SELECT 1
            FROM "advisor_turns" answer
           WHERE answer."organization_id" = ${cell.organizationId}
             AND answer."project_id" = ${cell.projectId}
             AND answer."adjudication_session_id" = ${cell.adjudicationSessionId}
             AND answer."source_requirement_id" = ${cell.sourceRequirementId}
             AND answer."kind" = 'HUMAN_ANSWER'
             AND NOT EXISTS (
               SELECT 1
                 FROM "advisor_turns" proposal
                WHERE proposal."organization_id" = answer."organization_id"
                  AND proposal."reply_to_advisor_turn_id" = answer."advisor_turn_id"
                  AND proposal."kind" = 'ASSISTANT_PROPOSAL'
             )
        )
      ) AS "active"
    `;
    return rows[0]?.active === true;
  }

  /** A failed retry cannot mint a second successful proposal for one answer. */
  private async hasProposalForAnswer(
    transaction: Prisma.TransactionClient,
    cell: {
      organizationId: string;
      projectId: string;
      adjudicationSessionId: string;
      sourceRequirementId: string;
    },
    advisorAnswerTurnId: string,
  ): Promise<boolean> {
    const rows = await transaction.$queryRaw<{ exists: boolean }[]>`
      SELECT EXISTS (
        SELECT 1
          FROM "advisor_turns" proposal
         WHERE proposal."organization_id" = ${cell.organizationId}
           AND proposal."project_id" = ${cell.projectId}
           AND proposal."adjudication_session_id" = ${cell.adjudicationSessionId}
           AND proposal."source_requirement_id" = ${cell.sourceRequirementId}
           AND proposal."kind" = 'ASSISTANT_PROPOSAL'
           AND proposal."reply_to_advisor_turn_id" = ${advisorAnswerTurnId}::uuid
      ) AS "exists"
    `;
    return rows[0]?.exists === true;
  }

  private async retryIsAvailable(
    transaction: Prisma.TransactionClient,
    write: AdjudicationRunCreate,
  ): Promise<boolean> {
    if (write.retryOfAssistantRunId === null) {
      return true;
    }
    const previous = await transaction.assistantRun.findFirst({
      where: {
        organizationId: write.organizationId,
        projectId: write.input.projectId,
        sourceRequirementId: write.input.sourceRequirementId,
        adjudicationSessionId: write.input.adjudicationSessionId,
        kind: 'ADJUDICATION_ADVISOR',
        id: write.retryOfAssistantRunId,
      },
      select: { id: true, inputSnapshot: true },
    });
    if (previous === null || asRow(previous.inputSnapshot)['operation'] !== write.input.operation) {
      return false;
    }
    const failure = await transaction.assistantRunFailure.findFirst({
      where: { organizationId: write.organizationId, assistantRunId: previous.id },
      select: { id: true },
    });
    return failure !== null;
  }
}
