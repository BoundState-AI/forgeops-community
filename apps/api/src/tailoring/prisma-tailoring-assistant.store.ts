// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  AssistantDispositionSchema,
  AssistantRunFailureSchema,
  AssistantRunSchema,
  AssistantRunSummarySchema,
  canonicalNotApplicablePayload,
  MAX_ADJUDICATION_CONTEXT_ITEMS,
  RequirementLocatorSchema,
  SourceRequirementSchema,
  TailoringAssessmentSchema,
  TailoringAssistantInputSchema,
  TailoringAssistantProposalSchema,
  TailoringCodeDefinitionSchema,
  TailoringEvidenceSummarySchema,
  TailoringSchemeSchema,
  ProjectScopeClaimSchema,
  type AssistantDisposition,
  type AssistantRun,
  type AssistantRunSummary,
  type SourceRequirement,
  type TailoringAssessment,
  type TailoringScheme,
} from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import { AuditService } from '../audit/audit.service';
import { type Prisma, PrismaService } from '../infrastructure/database/prisma.service';
import {
  AssistantAdmissionError,
  AssistantContextConflictError,
  type AssistantContextLoadResult,
  type AssistantDispositionWrite,
  type AssistantFailureWrite,
  type AssistantProposalWrite,
  type AssistantRunCreate,
  type RecordAssistantDispositionResult,
  type TailoringAssistantStore,
} from './tailoring-assistant.store';

const ASSISTANT_REQUEST_WINDOW_MS = 60_000;
const MAX_ASSISTANT_REQUESTS_PER_ACTOR_PER_WINDOW = 5;
const PENDING_ASSISTANT_RUN_WINDOW_MS = 2 * 60_000;

function isAssistantContextSnapshotConflict(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }

  return [
    'AssistantRun context snapshot must exactly match the selected scheme, scope claims, and evidence summaries',
    'AssistantRun input snapshot omitted the current matrix assessment',
    'AssistantRun input assessment must be the current assessment for its matrix cell',
    'AssistantRun current-assessment snapshot must exactly match the current matrix assessment',
  ].some((message) => error.message.includes(message));
}

function isEvidenceArtifactEligibilityViolation(error: unknown): boolean {
  return (
    error instanceof Error &&
    error.message.includes(
      'Tailoring evidence must cite a frozen document revision with release provenance',
    )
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

interface StoredAssessmentRow {
  id: string;
  organizationId: string;
  projectId: string;
  sourceRequirementId: string;
  applicability: string;
  tailoringSchemeId: string | null;
  code: string | null;
  rationale: string | null;
  adjudicatedByPersonId: string;
  adjudicatedAt: Date;
  supersedesAssessmentId: string | null;
  supersededAt: Date | null;
  assistantRunId: string | null;
  assistantProposalId: string | null;
  applicabilityRequestId: string | null;
}

interface StoredRunRow {
  id: string;
  organizationId: string;
  programId: string;
  projectId: string;
  requirementSetId: string;
  sourceRequirementId: string;
  tailoringSchemeId: string;
  retryOfAssistantRunId: string | null;
  actorPersonId: string;
  actorSessionId: string | null;
  model: string;
  reasoningLevel: string;
  promptTemplateVersion: string;
  inputSnapshot: unknown;
  inputSha256: string;
  requestedAt: Date;
}

interface StoredProposalRow {
  id: string;
  organizationId: string;
  assistantRunId: string;
  tailoringSchemeId: string;
  proposedApplicability: string;
  proposedTailoringCodeId: string | null;
  proposedRationale: string | null;
  identifiedEvidenceNeeds: unknown;
  possibleGap: string | null;
  proposedClosureAction: string | null;
  citedSupportingSourceText: unknown;
  assumptions: unknown;
  uncertainty: string | null;
  confidence: { toString(): string } | number | null;
  outputSnapshot: unknown;
  outputSha256: string;
  createdAt: Date;
}

interface StoredFailureRow {
  id: string;
  organizationId: string;
  assistantRunId: string;
  code: string;
  message: string;
  occurredAt: Date;
}

interface StoredDispositionRow {
  id: string;
  organizationId: string;
  assistantRunId: string;
  assistantProposalId: string;
  action: string;
  actorPersonId: string;
  actorSessionId: string | null;
  assessmentId: string | null;
  rejectionReason: string | null;
  occurredAt: Date;
}

function toRequirement(row: StoredRequirementRow): SourceRequirement {
  return SourceRequirementSchema.parse({
    id: row.id,
    organizationId: row.organizationId,
    documentRevisionId: row.documentRevisionId,
    sourceTag: row.sourceTag,
    verbatimText: row.verbatimText,
    sourceModality: row.sourceModality,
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
    provenance: row.provenance,
    createdAt: row.createdAt.toISOString(),
  });
}

function toAssessment(row: StoredAssessmentRow): TailoringAssessment {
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
    assistantRunId: row.assistantRunId,
    assistantProposalId: row.assistantProposalId,
    applicabilityRequestId: row.applicabilityRequestId,
  });
}

function toProposal(row: StoredProposalRow) {
  return TailoringAssistantProposalSchema.parse({
    proposedApplicability: row.proposedApplicability,
    proposedTailoringCodeId: row.proposedTailoringCodeId,
    proposedRationale: row.proposedRationale,
    identifiedEvidenceNeeds: row.identifiedEvidenceNeeds,
    possibleGap: row.possibleGap,
    proposedClosureAction: row.proposedClosureAction,
    citedSupportingSourceText: row.citedSupportingSourceText,
    assumptions: row.assumptions,
    uncertainty: row.uncertainty,
    confidence: row.confidence === null ? null : Number(row.confidence),
  });
}

function toFailure(row: StoredFailureRow) {
  return AssistantRunFailureSchema.parse({
    code: row.code,
    message: row.message,
    occurredAt: row.occurredAt.toISOString(),
  });
}

function toDisposition(row: StoredDispositionRow): AssistantDisposition {
  return AssistantDispositionSchema.parse({
    id: row.id,
    assistantRunId: row.assistantRunId,
    assistantProposalId: row.assistantProposalId,
    action: row.action,
    actorPersonId: row.actorPersonId,
    actorSessionId: row.actorSessionId,
    assessmentId: row.assessmentId,
    rejectionReason: row.rejectionReason,
    occurredAt: row.occurredAt.toISOString(),
  });
}

function toRun(
  run: StoredRunRow,
  proposal: StoredProposalRow | null,
  failure: StoredFailureRow | null,
  disposition: StoredDispositionRow | null,
): AssistantRun {
  return AssistantRunSchema.parse({
    id: run.id,
    organizationId: run.organizationId,
    programId: run.programId,
    projectId: run.projectId,
    requirementSetId: run.requirementSetId,
    sourceRequirementId: run.sourceRequirementId,
    tailoringSchemeId: run.tailoringSchemeId,
    retryOfAssistantRunId: run.retryOfAssistantRunId,
    actorPersonId: run.actorPersonId,
    actorSessionId: run.actorSessionId,
    model: run.model,
    reasoningLevel: run.reasoningLevel,
    promptTemplateVersion: run.promptTemplateVersion,
    inputSnapshot: TailoringAssistantInputSchema.parse(run.inputSnapshot),
    inputSha256: run.inputSha256,
    requestedAt: run.requestedAt.toISOString(),
    status: proposal === null ? (failure === null ? 'PENDING' : 'FAILED') : 'PROPOSED',
    proposal: proposal === null ? null : toProposal(proposal),
    failure: failure === null ? null : toFailure(failure),
    disposition: disposition === null ? null : toDisposition(disposition),
  });
}

/** PostgreSQL UUID equality is case-insensitive; advisory lock names must be too. */
function canonicalUuid(value: string): string {
  return value.toLowerCase();
}

function asJson(value: unknown): Prisma.InputJsonValue {
  // All call sites pass a Zod-validated, JSON-compatible value. This cast only
  // bridges Prisma's structural Json typing, it does not serialize or transform
  // the immutable snapshot.
  return value as Prisma.InputJsonValue;
}

@Injectable()
export class PrismaTailoringAssistantStore implements TailoringAssistantStore {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
    @Inject(AuditService)
    private readonly audit: AuditService,
  ) {}

  async loadContext(
    organizationId: string,
    projectId: string,
    requirementSetId: string,
    sourceRequirementId: string,
  ): Promise<AssistantContextLoadResult> {
    const project = await this.prisma.project.findFirst({
      where: { organizationId, id: projectId },
      select: { id: true, programId: true },
    });
    const requirement = await this.prisma.sourceRequirement.findFirst({
      where: { organizationId, id: sourceRequirementId, requirementSetId },
    });

    if (project === null || requirement === null) {
      return { kind: 'NOT_FOUND' };
    }

    const tailoringScheme = await this.activeTailoringScheme(organizationId, projectId);

    if (tailoringScheme === null) {
      return { kind: 'NO_ACTIVE_SCHEME' };
    }

    const [assessment, scopeClaims] = await Promise.all([
      this.prisma.tailoringAssessment.findFirst({
        where: {
          organizationId,
          projectId,
          sourceRequirementId,
          supersededAt: null,
        },
        orderBy: { adjudicatedAt: 'desc' },
      }),
      this.prisma.projectScopeClaim.findMany({
        where: {
          organizationId,
          projectId,
          OR: [{ sourceRequirementId: null }, { sourceRequirementId }],
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
    ]);
    const evidenceLinks =
      assessment === null
        ? []
        : await this.prisma.tailoringEvidenceLink.findMany({
            where: {
              organizationId,
              projectId,
              sourceRequirementId,
              tailoringAssessmentId: assessment.id,
              artifactDocumentRevisionId: { not: null },
            },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          });

    return {
      kind: 'FOUND',
      programId: project.programId,
      requirement: toRequirement(requirement as StoredRequirementRow),
      currentAssessment:
        assessment === null ? null : toAssessment(assessment as StoredAssessmentRow),
      tailoringScheme,
      scopeClaims: scopeClaims.map((claim) =>
        ProjectScopeClaimSchema.parse({
          id: claim.id,
          projectId: claim.projectId,
          sourceRequirementId: claim.sourceRequirementId,
          statement: claim.statement,
          sourceLabel: claim.sourceLabel,
        }),
      ),
      evidenceSummaries: evidenceLinks.map((link) =>
        TailoringEvidenceSummarySchema.parse({
          id: link.id,
          projectId: link.projectId,
          sourceRequirementId: link.sourceRequirementId,
          tailoringAssessmentId: link.tailoringAssessmentId,
          artifactDocumentRevisionId: link.artifactDocumentRevisionId,
          summary: link.summary,
          sourceLabel: link.sourceLabel,
        }),
      ),
    };
  }

  async activeTailoringScheme(
    organizationId: string,
    projectId: string,
  ): Promise<TailoringScheme | null> {
    const scheme = await this.prisma.tailoringScheme.findFirst({
      where: { organizationId, projectId, isActive: true },
      orderBy: { createdAt: 'desc' },
    });

    if (scheme === null) {
      return null;
    }

    const codes = await this.prisma.tailoringCode.findMany({
      where: { organizationId, tailoringSchemeId: scheme.id },
      orderBy: [{ codeId: 'asc' }, { id: 'asc' }],
    });

    return TailoringSchemeSchema.parse({
      id: scheme.id,
      projectId: scheme.projectId,
      name: scheme.name,
      description: scheme.description,
      codes: codes.map((code) =>
        TailoringCodeDefinitionSchema.parse({
          id: code.codeId,
          label: code.label,
          definition: code.definition,
          requiresRationale: code.requiresRationale,
          requiresEvidence: code.requiresEvidence,
          countsAsGap: code.countsAsGap,
          requiresExternalAcceptance: code.requiresExternalAcceptance,
          isTerminal: code.isTerminal,
        }),
      ),
    });
  }

  async retryIsAvailable(
    organizationId: string,
    projectId: string,
    requirementSetId: string,
    sourceRequirementId: string,
    retryOfAssistantRunId: string,
  ): Promise<boolean> {
    const previous = await this.prisma.assistantRun.findFirst({
      where: {
        organizationId,
        projectId,
        requirementSetId,
        sourceRequirementId,
        id: retryOfAssistantRunId,
      },
      select: { id: true },
    });

    return previous !== null;
  }

  async createRun(write: AssistantRunCreate): Promise<AssistantRun> {
    try {
      const created = await this.prisma.$transaction(async (transaction) => {
        // Serialize admission for this tenant/actor so concurrent requests
        // cannot each observe capacity and fan out into expensive model calls.
        const actorLockKey = `tailoring-assistant:${canonicalUuid(
          write.organizationId,
        )}:${canonicalUuid(write.actorPersonId)}`;
        await transaction.$executeRaw`
        SELECT pg_advisory_xact_lock(hashtextextended(${actorLockKey}, 0))
      `;

        // Match the matrix writers' cell lock. Context was read before this
        // short transaction, so acquiring the lock before the INSERT lets the
        // database snapshot trigger reject a run if an assessment appeared in
        // between the read and this provenance commit. The network call still
        // happens only after this transaction has committed.
        const cellLockKey = `${canonicalUuid(write.organizationId)}:${canonicalUuid(
          write.input.projectId,
        )}:${canonicalUuid(write.input.sourceRequirementId)}`;
        await transaction.$executeRaw`
        SELECT pg_advisory_xact_lock(hashtextextended(${cellLockKey}, 0))
      `;

        const recentRequestCount = await transaction.assistantRun.count({
          where: {
            organizationId: write.organizationId,
            actorPersonId: write.actorPersonId,
            kind: 'TAILORING_PROPOSAL',
            requestedAt: {
              gte: new Date(write.requestedAt.getTime() - ASSISTANT_REQUEST_WINDOW_MS),
            },
          },
        });
        if (recentRequestCount >= MAX_ASSISTANT_REQUESTS_PER_ACTOR_PER_WINDOW) {
          throw new AssistantAdmissionError('ACTOR_RATE_LIMIT');
        }

        const latestCellRun = await transaction.assistantRun.findFirst({
          where: {
            organizationId: write.organizationId,
            kind: 'TAILORING_PROPOSAL',
            projectId: write.input.projectId,
            requirementSetId: write.input.requirementSetId,
            sourceRequirementId: write.input.sourceRequirementId,
          },
          orderBy: [{ requestedAt: 'desc' }, { id: 'desc' }],
          select: { id: true, requestedAt: true },
        });
        if (latestCellRun !== null) {
          const [proposal, failure] = await Promise.all([
            transaction.assistantProposal.findFirst({
              where: { organizationId: write.organizationId, assistantRunId: latestCellRun.id },
              select: { id: true },
            }),
            transaction.assistantRunFailure.findFirst({
              where: { organizationId: write.organizationId, assistantRunId: latestCellRun.id },
              select: { id: true },
            }),
          ]);
          if (
            proposal === null &&
            failure === null &&
            latestCellRun.requestedAt.getTime() >=
              write.requestedAt.getTime() - PENDING_ASSISTANT_RUN_WINDOW_MS
          ) {
            throw new AssistantAdmissionError('PENDING_CELL_RUN');
          }
        }

        const run = await transaction.assistantRun.create({
          data: {
            id: write.id,
            organizationId: write.organizationId,
            programId: write.input.programId,
            projectId: write.input.projectId,
            requirementSetId: write.input.requirementSetId,
            sourceRequirementId: write.input.sourceRequirementId,
            tailoringSchemeId: write.input.tailoringScheme.id,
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
          },
        });

        await this.audit.record(transaction, {
          organizationId: write.organizationId,
          actorPersonId: write.actorPersonId,
          actorSessionId: write.actorSessionId,
          assistantRunId: write.id,
          action: 'tailoring.assistant.requested',
          objectType: 'AssistantRun',
          objectId: write.id,
          summary: `Requested tailoring assistant help for requirement ${write.input.sourceRequirementId}`,
          details: {
            projectId: write.input.projectId,
            requirementSetId: write.input.requirementSetId,
            sourceRequirementId: write.input.sourceRequirementId,
            model: write.model,
            reasoningLevel: write.reasoningLevel,
            promptTemplateVersion: write.promptTemplateVersion,
            inputSha256: write.inputSha256,
            retryOfAssistantRunId: write.retryOfAssistantRunId,
          },
        });

        return run;
      });

      return toRun(created as StoredRunRow, null, null, null);
    } catch (error) {
      if (isAssistantContextSnapshotConflict(error)) {
        throw new AssistantContextConflictError();
      }

      throw error;
    }
  }

  async recordProposal(write: AssistantProposalWrite): Promise<void> {
    await this.prisma.$transaction(async (transaction) => {
      const run = await transaction.assistantRun.findFirst({
        where: { organizationId: write.organizationId, id: write.assistantRunId },
        select: { id: true, tailoringSchemeId: true },
      });

      if (run === null) {
        throw new Error('Assistant run disappeared before proposal persistence.');
      }

      const proposalId = uuidv7();
      await transaction.assistantProposal.create({
        data: {
          id: proposalId,
          organizationId: write.organizationId,
          assistantRunId: run.id,
          tailoringSchemeId: run.tailoringSchemeId,
          proposedApplicability: write.proposal.proposedApplicability,
          proposedTailoringCodeId: write.proposal.proposedTailoringCodeId,
          proposedRationale: write.proposal.proposedRationale,
          identifiedEvidenceNeeds: asJson(write.proposal.identifiedEvidenceNeeds),
          possibleGap: write.proposal.possibleGap,
          proposedClosureAction: write.proposal.proposedClosureAction,
          citedSupportingSourceText: asJson(write.proposal.citedSupportingSourceText),
          assumptions: asJson(write.proposal.assumptions),
          uncertainty: write.proposal.uncertainty,
          confidence: write.proposal.confidence,
          outputSnapshot: asJson(write.proposal),
          outputSha256: write.outputSha256,
        },
      });

      await this.audit.record(transaction, {
        organizationId: write.organizationId,
        actorPersonId: write.actorPersonId,
        actorSessionId: write.actorSessionId,
        assistantRunId: run.id,
        action: 'tailoring.assistant.proposed',
        objectType: 'AssistantProposal',
        objectId: proposalId,
        summary: `Recorded tailoring assistant proposal for run ${run.id}`,
        details: { assistantRunId: run.id, outputSha256: write.outputSha256 },
      });
    });
  }

  async recordFailure(write: AssistantFailureWrite): Promise<void> {
    await this.prisma.$transaction(async (transaction) => {
      const run = await transaction.assistantRun.findFirst({
        where: { organizationId: write.organizationId, id: write.assistantRunId },
        select: { id: true },
      });

      if (run === null) {
        throw new Error('Assistant run disappeared before failure persistence.');
      }

      const failureId = uuidv7();
      await transaction.assistantRunFailure.create({
        data: {
          id: failureId,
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
        action: 'tailoring.assistant.failed',
        objectType: 'AssistantRunFailure',
        objectId: failureId,
        summary: `Recorded tailoring assistant failure for run ${run.id}`,
        details: { assistantRunId: run.id, code: write.failure.code },
      });
    });
  }

  async findRun(organizationId: string, assistantRunId: string): Promise<AssistantRun | null> {
    const run = await this.prisma.assistantRun.findFirst({
      where: { organizationId, id: assistantRunId },
    });

    if (run === null) {
      return null;
    }

    const [proposal, failure, disposition] = await Promise.all([
      this.prisma.assistantProposal.findFirst({
        where: { organizationId, assistantRunId: run.id },
      }),
      this.prisma.assistantRunFailure.findFirst({
        where: { organizationId, assistantRunId: run.id },
      }),
      this.prisma.assistantDisposition.findFirst({
        where: { organizationId, assistantRunId: run.id },
      }),
    ]);

    return toRun(
      run as StoredRunRow,
      proposal as StoredProposalRow | null,
      failure as StoredFailureRow | null,
      disposition as StoredDispositionRow | null,
    );
  }

  async latestRunSummaries(
    organizationId: string,
    projectId: string,
    requirementSetId: string,
    sourceRequirementIds: readonly string[],
  ): Promise<ReadonlyMap<string, AssistantRunSummary>> {
    if (sourceRequirementIds.length === 0) {
      return new Map();
    }

    const runs = await this.prisma.assistantRun.findMany({
      where: {
        organizationId,
        projectId,
        requirementSetId,
        // Adjudication Phase 1 stores its advisor turns in the same immutable
        // run ledger. They have a different input snapshot contract and are
        // not tailoring-cell summaries, so never feed them through the T2
        // TailoringAssistantInputSchema parser used by this matrix view.
        kind: 'TAILORING_PROPOSAL',
        sourceRequirementId: { in: [...sourceRequirementIds] },
      },
      orderBy: [{ requestedAt: 'desc' }, { id: 'desc' }],
    });
    const latestByRequirement = new Map<string, StoredRunRow>();

    for (const rawRun of runs) {
      const run = rawRun as StoredRunRow;
      if (!latestByRequirement.has(run.sourceRequirementId)) {
        latestByRequirement.set(run.sourceRequirementId, run);
      }
    }

    const latestIds = [...latestByRequirement.values()].map((run) => run.id);
    const [proposals, failures, dispositions] = await Promise.all([
      this.prisma.assistantProposal.findMany({
        where: { organizationId, assistantRunId: { in: latestIds } },
      }),
      this.prisma.assistantRunFailure.findMany({
        where: { organizationId, assistantRunId: { in: latestIds } },
      }),
      this.prisma.assistantDisposition.findMany({
        where: { organizationId, assistantRunId: { in: latestIds } },
      }),
    ]);
    const proposalByRun = new Map(
      proposals.map((proposal) => [proposal.assistantRunId, proposal as StoredProposalRow]),
    );
    const failureByRun = new Map(
      failures.map((failure) => [failure.assistantRunId, failure as StoredFailureRow]),
    );
    const dispositionByRun = new Map(
      dispositions.map((disposition) => [
        disposition.assistantRunId,
        disposition as StoredDispositionRow,
      ]),
    );
    const summaries = new Map<string, AssistantRunSummary>();

    for (const run of latestByRequirement.values()) {
      const summary: Record<string, unknown> = {
        ...toRun(
          run,
          proposalByRun.get(run.id) ?? null,
          failureByRun.get(run.id) ?? null,
          dispositionByRun.get(run.id) ?? null,
        ),
      };
      // The summary schema is strict so the private request snapshot cannot
      // ride into a matrix row; the redaction must happen here rather than be
      // implied by the schema's omitted fields.
      delete summary['inputSnapshot'];
      delete summary['inputSha256'];
      summaries.set(run.sourceRequirementId, AssistantRunSummarySchema.parse(summary));
    }

    return summaries;
  }

  async recordDisposition(
    write: AssistantDispositionWrite,
  ): Promise<RecordAssistantDispositionResult> {
    const organizationId = canonicalUuid(write.organizationId);

    try {
      return await this.prisma.$transaction(async (transaction) => {
        const run = await transaction.assistantRun.findFirst({
          where: { organizationId, id: write.assistantRunId },
        });

        if (run === null) {
          return { kind: 'NOT_FOUND' } as const;
        }

        const evidenceInputs = write.evidence ?? [];

        // Serialize on the cell lock BEFORE reading the prior disposition. Two
        // concurrent adjudications can both observe "no disposition yet" if the
        // check precedes the lock; the loser then hits the unique constraint as
        // a raw persistence failure instead of this typed ALREADY_DISPOSED
        // verdict.
        const cellLockKey = `${organizationId}:${run.projectId.toLowerCase()}:${run.sourceRequirementId.toLowerCase()}`;
        await transaction.$executeRaw`
        SELECT pg_advisory_xact_lock(hashtextextended(${cellLockKey}, 0))
      `;

        if (evidenceInputs.length > 0) {
          // Evidence is retained across assessment history and all of it is
          // sent to the adjudication advisor. Serialize the count with the
          // standalone evidence and manual-assessment mutation paths.
          const lockedRequirement = await transaction.$queryRaw<{ id: string }[]>`
            SELECT "source_requirement_id" AS "id"
              FROM "source_requirements"
             WHERE "organization_id" = ${organizationId}
               AND "source_requirement_id" = ${run.sourceRequirementId}
             FOR UPDATE
          `;
          if (lockedRequirement.length !== 1) {
            return { kind: 'NOT_FOUND' } as const;
          }
          const evidenceCount = await transaction.tailoringEvidenceLink.count({
            where: {
              organizationId,
              projectId: run.projectId,
              sourceRequirementId: run.sourceRequirementId,
            },
          });
          if (evidenceCount + evidenceInputs.length > MAX_ADJUDICATION_CONTEXT_ITEMS) {
            return { kind: 'CONTEXT_LIMIT_EXCEEDED' } as const;
          }
        }

        const [proposal, existingDisposition] = await Promise.all([
          transaction.assistantProposal.findFirst({
            where: { organizationId, assistantRunId: run.id },
          }),
          transaction.assistantDisposition.findFirst({
            where: { organizationId, assistantRunId: run.id },
            select: { id: true },
          }),
        ]);

        if (proposal === null) {
          return { kind: 'NOT_PROPOSED' } as const;
        }

        if (existingDisposition !== null) {
          return { kind: 'ALREADY_DISPOSED' } as const;
        }

        let assessmentId: string | null = null;
        const occurredAt = new Date();

        if (write.action !== 'REJECT') {
          const current = await transaction.tailoringAssessment.findFirst({
            where: {
              organizationId,
              projectId: run.projectId,
              sourceRequirementId: run.sourceRequirementId,
              supersededAt: null,
            },
            select: { id: true },
          });
          if ((current?.id ?? null) !== run.inputAssessmentId) {
            return {
              kind: 'PREDECESSOR_CONFLICT',
              currentAssessmentId: current?.id ?? null,
            } as const;
          }

          const values =
            write.action === 'ACCEPT'
              ? {
                  applicability: proposal.proposedApplicability,
                  code: proposal.proposedTailoringCodeId,
                  rationale: proposal.proposedRationale,
                }
              : write.assessment;

          if (values === null) {
            throw new Error('An accepting disposition must supply assessment values.');
          }

          // Validate the entire N/A approval artifact before retiring the
          // current assessment or its gap. Typed conflicts return normally, so
          // any validation after mutation would otherwise commit partial state.
          if (values.applicability === 'NOT_APPLICABLE') {
            if (!values.rationale || values.rationale.trim().length === 0) {
              throw new Error(
                'A NOT_APPLICABLE assistant disposition requires a non-blank rationale.',
              );
            }
            const requestId = write.applicabilityRequestId ?? null;
            if (!requestId) {
              return { kind: 'NA_APPROVAL_REQUIRED' } as const;
            }
            const approved = await transaction.tailoringApplicabilityRequest.findFirst({
              where: {
                organizationId,
                id: requestId,
                projectId: run.projectId,
                sourceRequirementId: run.sourceRequirementId,
                proposedApplicability: 'NOT_APPLICABLE',
              },
              include: { approval: true },
            });
            if (!approved || !approved.approval) {
              return { kind: 'NA_APPROVAL_REQUIRED' } as const;
            }
            if (approved.requesterPersonId !== canonicalUuid(write.actorPersonId)) {
              return { kind: 'NA_APPROVAL_REQUIRED' } as const;
            }
            if (approved.approval.approverPersonId === approved.requesterPersonId) {
              return { kind: 'NA_APPROVAL_REQUIRED' } as const;
            }
            if ((approved.supersedesAssessmentId ?? null) !== (current?.id ?? null)) {
              return {
                kind: 'PREDECESSOR_CONFLICT',
                currentAssessmentId: current?.id ?? null,
              } as const;
            }
            const canonical = canonicalNotApplicablePayload({
              tailoringSchemeId: run.tailoringSchemeId ?? null,
              code: values.code ?? null,
              rationale: values.rationale,
              supersedesAssessmentId: current?.id ?? null,
            });
            const digest = createHash('sha256').update(canonical, 'utf8').digest('hex');
            if (digest !== approved.payloadDigest) {
              return { kind: 'NA_APPROVAL_REQUIRED' } as const;
            }
            assessmentId = approved.id;
          } else {
            assessmentId = uuidv7();
          }

          let supersededGapId: string | null = null;

          if (current !== null) {
            const retired = await transaction.tailoringAssessment.updateMany({
              where: {
                id: current.id,
                organizationId,
                projectId: run.projectId,
                sourceRequirementId: run.sourceRequirementId,
                supersededAt: null,
              },
              data: { supersededAt: occurredAt },
            });

            if (retired.count !== 1) {
              const replacement = await transaction.tailoringAssessment.findFirst({
                where: {
                  organizationId,
                  projectId: run.projectId,
                  sourceRequirementId: run.sourceRequirementId,
                  supersededAt: null,
                },
                select: { id: true },
              });
              return {
                kind: 'PREDECESSOR_CONFLICT',
                currentAssessmentId: replacement?.id ?? null,
              } as const;
            }

            // Like the manual path, a conflict must not depend on optional gap
            // persistence. Inspect the predecessor gap only after this run has
            // successfully retired the assessment it actually saw.
            const previousGap = await transaction.gap.findFirst({
              where: { organizationId, tailoringAssessmentId: current.id },
            });

            if (previousGap?.state === 'OPEN') {
              await transaction.gap.update({
                where: { id: previousGap.id },
                data: { state: 'SUPERSEDED', supersededAt: occurredAt },
              });
              supersededGapId = previousGap.id;
            }
          }

          await transaction.tailoringAssessment.create({
            data: {
              id: assessmentId,
              organizationId,
              projectId: run.projectId,
              sourceRequirementId: run.sourceRequirementId,
              applicability: values.applicability,
              tailoringSchemeId: run.tailoringSchemeId,
              code: values.code,
              rationale: values.rationale,
              adjudicatedByPersonId: write.actorPersonId,
              adjudicatedAt: occurredAt,
              supersedesAssessmentId: current?.id ?? null,
              assistantRunId: run.id,
              assistantProposalId: proposal.id,
              applicabilityRequestId:
                values.applicability === 'NOT_APPLICABLE' ? assessmentId : null,
            },
          });

          await this.audit.record(transaction, {
            organizationId,
            actorPersonId: write.actorPersonId,
            actorSessionId: write.actorSessionId,
            assistantRunId: run.id,
            action: 'tailoring.assessments.record',
            objectType: 'TailoringAssessment',
            objectId: assessmentId,
            summary: `Recorded tailoring assessment for requirement ${run.sourceRequirementId}`,
            details: {
              projectId: run.projectId,
              sourceRequirementId: run.sourceRequirementId,
              supersedesAssessmentId: current?.id ?? null,
              applicability: values.applicability,
              applicabilityRequestId:
                values.applicability === 'NOT_APPLICABLE' ? assessmentId : null,
              assistantRunId: run.id,
              assistantProposalId: proposal.id,
            },
          });

          if (supersededGapId !== null) {
            await this.audit.record(transaction, {
              organizationId,
              actorPersonId: write.actorPersonId,
              actorSessionId: write.actorSessionId,
              assistantRunId: run.id,
              action: 'tailoring.gaps.superseded',
              objectType: 'Gap',
              objectId: supersededGapId,
              summary: `Superseded gap for requirement ${run.sourceRequirementId}`,
              details: {
                projectId: run.projectId,
                sourceRequirementId: run.sourceRequirementId,
                supersedingAssessmentId: assessmentId,
              },
            });
          }

          // Public schemas default evidence to an empty list. Retain that
          // normalization for controlled callers that construct the persisted
          // disposition command directly (including compatibility migrations).
          for (const evidenceInput of evidenceInputs) {
            const evidence = await transaction.tailoringEvidenceLink.create({
              data: {
                id: uuidv7(),
                organizationId,
                projectId: run.projectId,
                sourceRequirementId: run.sourceRequirementId,
                tailoringAssessmentId: assessmentId,
                artifactDocumentRevisionId: evidenceInput.artifactDocumentRevisionId,
                summary: evidenceInput.summary,
                sourceLabel: evidenceInput.sourceLabel,
              },
            });

            await this.audit.record(transaction, {
              organizationId,
              actorPersonId: write.actorPersonId,
              actorSessionId: write.actorSessionId,
              assistantRunId: run.id,
              action: 'tailoring.evidence.recorded',
              objectType: 'TailoringEvidenceLink',
              objectId: evidence.id,
              summary: `Recorded evidence for tailoring assessment ${assessmentId}`,
              details: {
                projectId: run.projectId,
                sourceRequirementId: run.sourceRequirementId,
                tailoringAssessmentId: assessmentId,
                artifactDocumentRevisionId: evidenceInput.artifactDocumentRevisionId,
              },
            });
          }

          const selectedCode =
            values.code === null
              ? null
              : await transaction.tailoringCode.findFirst({
                  where: {
                    organizationId,
                    tailoringSchemeId: run.tailoringSchemeId,
                    codeId: values.code,
                  },
                  select: {
                    countsAsGap: true,
                    requiresExternalAcceptance: true,
                  },
                });

          if (selectedCode?.countsAsGap) {
            if (values.rationale === null) {
              throw new Error(
                'A gap-counting assistant disposition reached persistence without a rationale.',
              );
            }

            const gap = await transaction.gap.create({
              data: {
                id: uuidv7(),
                organizationId,
                projectId: run.projectId,
                sourceRequirementId: run.sourceRequirementId,
                tailoringAssessmentId: assessmentId,
                condition: values.rationale,
                requiresExternalAcceptance: selectedCode.requiresExternalAcceptance,
                supersedesGapId: supersededGapId,
              },
            });

            await this.audit.record(transaction, {
              organizationId,
              actorPersonId: write.actorPersonId,
              actorSessionId: write.actorSessionId,
              assistantRunId: run.id,
              action: 'tailoring.gaps.opened',
              objectType: 'Gap',
              objectId: gap.id,
              summary: `Opened gap for requirement ${run.sourceRequirementId}`,
              details: {
                projectId: run.projectId,
                sourceRequirementId: run.sourceRequirementId,
                tailoringAssessmentId: assessmentId,
                supersedesGapId: supersededGapId,
              },
            });
          }
        }

        const dispositionId = uuidv7();
        const disposition = await transaction.assistantDisposition.create({
          data: {
            id: dispositionId,
            organizationId,
            assistantRunId: run.id,
            assistantProposalId: proposal.id,
            action: write.action,
            actorPersonId: write.actorPersonId,
            actorSessionId: write.actorSessionId,
            assessmentId,
            rejectionReason: write.action === 'REJECT' ? write.rejectionReason : null,
            occurredAt,
          },
        });

        await this.audit.record(transaction, {
          organizationId,
          actorPersonId: write.actorPersonId,
          actorSessionId: write.actorSessionId,
          assistantRunId: run.id,
          action:
            write.action === 'ACCEPT'
              ? 'tailoring.assistant.accepted'
              : write.action === 'EDIT_AND_ACCEPT'
                ? 'tailoring.assistant.edited_and_accepted'
                : 'tailoring.assistant.rejected',
          objectType: 'AssistantDisposition',
          objectId: dispositionId,
          summary:
            write.action === 'REJECT'
              ? `Rejected tailoring assistant proposal for run ${run.id}`
              : `Recorded human tailoring assistant disposition for run ${run.id}`,
          details: {
            assistantRunId: run.id,
            assistantProposalId: proposal.id,
            action: write.action,
            assessmentId,
          },
        });

        return {
          kind: 'RECORDED',
          disposition: toDisposition(disposition as StoredDispositionRow),
        } as const;
      });
    } catch (error) {
      // The database remains the authority for artifact immutability. A
      // stale browser selection therefore becomes a safe public 4xx outcome,
      // while all unrelated persistence failures continue to surface normally.
      if (isEvidenceArtifactEligibilityViolation(error)) {
        return { kind: 'EVIDENCE_UNAVAILABLE' } as const;
      }

      throw error;
    }
  }
}
