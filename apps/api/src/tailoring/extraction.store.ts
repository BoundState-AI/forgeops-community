// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import {
  ExtractionEmptyAttestationSchema,
  ExtractionPromotionSchema,
  ExtractionRunSchema,
  ExtractionRunPageSchema,
  RequirementCandidateDispositionSchema,
  RequirementCandidateSchema,
  type CandidateDispositionKind,
  type CandidateOrigin,
  type ExtractionEmptyAttestation,
  type ExtractionPromotion,
  type ExtractionProviderKind,
  type ExtractionRun,
  type ExtractionRunListQuery,
  type ExtractionRunPage,
  type ExtractionRunState,
  type ExtractionRulePack,
  type ProposedRequirementCandidate,
  type RequirementCandidate,
  type RequirementCandidateDisposition,
  type RequirementCandidateLocator,
} from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import { AuditService } from '../audit/audit.service';
import { ForgeOpsError } from '../common/http/forgeops-error';
import { Prisma, PrismaService } from '../infrastructure/database/prisma.service';
import {
  isEmptyCorpusReadyForAttestation,
  latestDispositionByCandidate,
  projectCandidatesToImportRows,
  rederiveCorrectedSpan,
  unresolvedCandidateIds,
} from './candidate-review';
import {
  admitProposedCandidates,
  digestCandidateSet,
  digestProposedCandidate,
  sha256Hex,
} from './canonical-source';
import { parentFirst, requiredId } from './prisma-tailoring.store';
import { planRequirementImport } from './requirement-import';

export interface CreateExtractionRunWrite {
  organizationId: string;
  actorPersonId: string;
  actorSessionId: string | null;
  documentRevisionId: string;
  canonicalSourceArtifactId: string;
  originalSourceFileSha256: string;
  canonicalContentSha256: string;
  jobFingerprint: string;
  contractVersion: string;
  jobType: string;
  rulePack: ExtractionRulePack;
  analysisOptions: Record<string, string | number | boolean | null>;
  providerKind: ExtractionProviderKind;
}

export type CreateExtractionRunResult =
  | { kind: 'CREATED'; run: ExtractionRun }
  | { kind: 'EXISTING'; run: ExtractionRun; candidates: RequirementCandidate[] };

export interface CompleteExtractionRunWrite {
  organizationId: string;
  extractionRunId: string;
  externalJobId: string | null;
  canonicalBytes: Uint8Array;
  proposals: readonly ProposedRequirementCandidate[];
  actorPersonId: string;
  actorSessionId: string | null;
}

export type CompleteExtractionRunResult =
  | {
      kind: 'COMPLETED';
      run: ExtractionRun;
      candidates: RequirementCandidate[];
    }
  | {
      kind: 'SOURCE_TEXT_MISMATCH';
      run: ExtractionRun;
      ordinal: number;
      detail: string;
    }
  | { kind: 'ALREADY_TERMINAL'; run: ExtractionRun; candidates: RequirementCandidate[] }
  | { kind: 'NOT_FOUND' };

export interface FailExtractionRunWrite {
  organizationId: string;
  extractionRunId: string;
  failureCode: string;
  externalJobId: string | null;
  actorPersonId: string;
  actorSessionId: string | null;
}

export interface RecordDispositionWrite {
  organizationId: string;
  requirementCandidateId: string;
  kind: CandidateDispositionKind;
  selectedByteStart: number | null;
  selectedByteEnd: number | null;
  sourceTag: string | null;
  sourceModality: string | null;
  parentSourceTag: string | null;
  locator: RequirementCandidateLocator | null;
  reason: string | null;
  rederivedVerbatimText: string | null;
  actorPersonId: string;
  actorSessionId: string | null;
}

export type RecordDispositionResult =
  | { kind: 'RECORDED'; disposition: RequirementCandidateDisposition }
  | { kind: 'NOT_FOUND' }
  | { kind: 'RUN_NOT_REVIEWABLE'; runState: ExtractionRunState }
  | { kind: 'ATTESTED_TERMINAL' }
  | { kind: 'REJECT_REASON_REQUIRED' };

export interface AddHumanCandidateWrite {
  organizationId: string;
  extractionRunId: string;
  proposal: ProposedRequirementCandidate;
  actorPersonId: string;
  actorSessionId: string | null;
}

export type AddHumanCandidateResult =
  | { kind: 'CREATED'; candidate: RequirementCandidate }
  | { kind: 'NOT_FOUND' }
  | { kind: 'RUN_NOT_REVIEWABLE'; runState: ExtractionRunState }
  | { kind: 'ATTESTED_TERMINAL' };

export interface AttestEmptyRunWrite {
  organizationId: string;
  extractionRunId: string;
  rationale: string;
  actorPersonId: string;
  actorSessionId: string | null;
}

export type AttestEmptyRunResult =
  | { kind: 'ATTESTED'; attestation: ExtractionEmptyAttestation }
  | { kind: 'ALREADY_ATTESTED'; attestation: ExtractionEmptyAttestation }
  | { kind: 'NOT_FOUND' }
  | { kind: 'RUN_NOT_ATTESTABLE'; runState: ExtractionRunState }
  | { kind: 'NOT_EMPTY_CORPUS' };

export type PromoteExtractionRunResult =
  | {
      kind: 'PROMOTED';
      run: ExtractionRun;
      promotion: ExtractionPromotion;
      requirementSetId: string;
      importedCount: number;
      alreadyPromoted: false;
    }
  | {
      kind: 'ALREADY_PROMOTED';
      run: ExtractionRun;
      promotion: ExtractionPromotion;
      requirementSetId: string;
      importedCount: number;
      alreadyPromoted: true;
    }
  | { kind: 'NOT_FOUND' }
  | { kind: 'RUN_NOT_READY'; runState: ExtractionRunState }
  | { kind: 'UNRESOLVED'; unresolvedCandidateIds: string[] }
  | { kind: 'EMPTY_ATTESTATION_REQUIRED' }
  | { kind: 'IMPORT_REFUSED'; problems: unknown[] };

function toRun(row: {
  id: string;
  organizationId: string;
  documentRevisionId: string;
  canonicalSourceArtifactId: string;
  originalSourceFileSha256: string;
  canonicalContentSha256: string;
  jobFingerprint: string;
  contractVersion: string;
  jobType: string;
  rulePackName: string;
  rulePackVersion: string;
  rulePackDigest: string;
  analysisOptions: unknown;
  providerKind: ExtractionProviderKind;
  externalJobId: string | null;
  state: ExtractionRunState;
  failureCode: string | null;
  candidateSetDigest: string | null;
  requestedByPersonId: string;
  createdAt: Date;
  completedAt: Date | null;
}): ExtractionRun {
  return ExtractionRunSchema.parse({
    id: row.id,
    organizationId: row.organizationId,
    documentRevisionId: row.documentRevisionId,
    canonicalSourceArtifactId: row.canonicalSourceArtifactId,
    originalSourceFileSha256: row.originalSourceFileSha256,
    canonicalContentSha256: row.canonicalContentSha256,
    jobFingerprint: row.jobFingerprint,
    contractVersion: row.contractVersion,
    jobType: row.jobType,
    rulePack: {
      name: row.rulePackName,
      version: row.rulePackVersion,
      digest: row.rulePackDigest,
    },
    analysisOptions: row.analysisOptions as Record<string, string | number | boolean | null>,
    providerKind: row.providerKind,
    externalJobId: row.externalJobId,
    state: row.state,
    failureCode: row.failureCode,
    candidateSetDigest: row.candidateSetDigest,
    requestedByPersonId: row.requestedByPersonId,
    createdAt: row.createdAt.toISOString(),
    completedAt: row.completedAt?.toISOString() ?? null,
  });
}

function toCandidate(row: {
  id: string;
  organizationId: string;
  extractionRunId: string;
  ordinal: number;
  candidateOrigin?: CandidateOrigin | null;
  claimedSourceTag: string | null;
  claimedVerbatimText: string;
  byteStart: number;
  byteEnd: number;
  sourceModality: string | null;
  parentSourceTag: string | null;
  locatorPage: number | null;
  locatorSection: string | null;
  locatorAdditional: unknown;
  confidence: { toNumber(): number } | number | string;
  candidateDigest: string;
  createdAt: Date;
}): RequirementCandidate {
  const confidence =
    typeof row.confidence === 'number'
      ? row.confidence
      : typeof row.confidence === 'string'
        ? Number(row.confidence)
        : row.confidence.toNumber();
  return RequirementCandidateSchema.parse({
    id: row.id,
    organizationId: row.organizationId,
    extractionRunId: row.extractionRunId,
    ordinal: row.ordinal,
    candidateOrigin: row.candidateOrigin ?? 'MODEL_EXTRACTED',
    claimedSourceTag: row.claimedSourceTag,
    claimedVerbatimText: row.claimedVerbatimText,
    byteStart: row.byteStart,
    byteEnd: row.byteEnd,
    sourceModality: row.sourceModality,
    parentSourceTag: row.parentSourceTag,
    locator: {
      page: row.locatorPage,
      section: row.locatorSection,
      additional: (row.locatorAdditional ?? {}) as Record<string, string>,
    },
    confidence,
    candidateDigest: row.candidateDigest,
    createdAt: row.createdAt.toISOString(),
  });
}

function toDisposition(row: {
  id: string;
  organizationId: string;
  requirementCandidateId: string;
  kind: CandidateDispositionKind;
  selectedByteStart: number | null;
  selectedByteEnd: number | null;
  rederivedVerbatimText: string | null;
  sourceTag: string | null;
  sourceModality: string | null;
  parentSourceTag: string | null;
  locatorPage: number | null;
  locatorSection: string | null;
  locatorAdditional: unknown;
  reason: string | null;
  disposedByPersonId: string;
  disposedAt: Date;
}): RequirementCandidateDisposition {
  const hasLocator =
    row.locatorPage !== null || row.locatorSection !== null || row.locatorAdditional !== null;
  return RequirementCandidateDispositionSchema.parse({
    id: row.id,
    organizationId: row.organizationId,
    requirementCandidateId: row.requirementCandidateId,
    kind: row.kind,
    selectedByteStart: row.selectedByteStart,
    selectedByteEnd: row.selectedByteEnd,
    rederivedVerbatimText: row.rederivedVerbatimText,
    sourceTag: row.sourceTag,
    sourceModality: row.sourceModality,
    parentSourceTag: row.parentSourceTag,
    locator: hasLocator
      ? {
          page: row.locatorPage,
          section: row.locatorSection,
          additional: (row.locatorAdditional === null ? {} : row.locatorAdditional) as Record<
            string,
            string
          >,
        }
      : null,
    reason: row.reason,
    disposedByPersonId: row.disposedByPersonId,
    disposedAt: row.disposedAt.toISOString(),
  });
}

function toPromotion(row: {
  id: string;
  organizationId: string;
  extractionRunId: string;
  requirementSetId: string;
  promotionFingerprint: string;
  emptyAttestationId: string | null;
  promotedByPersonId: string;
  promotedAt: Date;
}): ExtractionPromotion {
  return ExtractionPromotionSchema.parse({
    id: row.id,
    organizationId: row.organizationId,
    extractionRunId: row.extractionRunId,
    requirementSetId: row.requirementSetId,
    promotionFingerprint: row.promotionFingerprint,
    emptyAttestationId: row.emptyAttestationId,
    promotedByPersonId: row.promotedByPersonId,
    promotedAt: row.promotedAt.toISOString(),
  });
}

function toEmptyAttestation(row: {
  id: string;
  organizationId: string;
  extractionRunId: string;
  rationale: string;
  attestedByPersonId: string;
  attestedSessionId: string | null;
  attestedAt: Date;
}): ExtractionEmptyAttestation {
  return ExtractionEmptyAttestationSchema.parse({
    id: row.id,
    organizationId: row.organizationId,
    extractionRunId: row.extractionRunId,
    rationale: row.rationale,
    attestedByPersonId: row.attestedByPersonId,
    attestedSessionId: row.attestedSessionId,
    attestedAt: row.attestedAt.toISOString(),
  });
}

function isTerminalRunState(state: ExtractionRunState): boolean {
  return (
    state === 'SUCCEEDED' || state === 'FAILED' || state === 'CANCELLED' || state === 'PROMOTED'
  );
}

@Injectable()
export class ExtractionStore {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
    @Inject(AuditService)
    private readonly audit: AuditService,
  ) {}

  async findRunByFingerprint(
    organizationId: string,
    jobFingerprint: string,
  ): Promise<{ run: ExtractionRun; candidates: RequirementCandidate[] } | null> {
    const row = await this.prisma.extractionRun.findFirst({
      where: { organizationId, jobFingerprint },
    });
    if (row === null) {
      return null;
    }
    const candidates = await this.listCandidates(organizationId, row.id);
    return { run: toRun(row as never), candidates };
  }

  async findRun(
    organizationId: string,
    extractionRunId: string,
  ): Promise<{ run: ExtractionRun; candidates: RequirementCandidate[] } | null> {
    const row = await this.prisma.extractionRun.findFirst({
      where: { organizationId, id: extractionRunId },
    });
    if (row === null) {
      return null;
    }
    const candidates = await this.listCandidates(organizationId, row.id);
    return { run: toRun(row as never), candidates };
  }

  async listRuns(
    organizationId: string,
    query: ExtractionRunListQuery,
  ): Promise<ExtractionRunPage> {
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.extractionRun.findMany({
        where: { organizationId },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: query.offset,
        take: query.limit,
      }),
      this.prisma.extractionRun.count({ where: { organizationId } }),
    ]);

    return ExtractionRunPageSchema.parse({
      items: rows.map((row) => toRun(row as never)),
      total,
      limit: query.limit,
      offset: query.offset,
      hasMore: query.offset + rows.length < total,
    });
  }

  async listCandidates(
    organizationId: string,
    extractionRunId: string,
  ): Promise<RequirementCandidate[]> {
    const rows = await this.prisma.requirementCandidate.findMany({
      where: { organizationId, extractionRunId },
      orderBy: [{ ordinal: 'asc' }, { id: 'asc' }],
    });
    return rows.map((row) => toCandidate(row as never));
  }

  async createRun(write: CreateExtractionRunWrite): Promise<CreateExtractionRunResult> {
    const id = uuidv7();
    const execute = (collision?: unknown): Promise<CreateExtractionRunResult> =>
      this.prisma.$transaction(async (transaction) => {
        const authority = await transaction.$queryRaw<{ allowed: boolean }[]>(Prisma.sql`
          SELECT forgeops_tail02_extraction_request_authorized(
            ${write.organizationId}::uuid, ${write.canonicalSourceArtifactId}::uuid,
            ${write.documentRevisionId}::uuid, ${write.actorPersonId}::uuid,
            ${write.actorSessionId}::uuid, ${write.originalSourceFileSha256}::text,
            ${write.canonicalContentSha256}::text
          ) AS allowed
        `);
        if (authority[0]?.allowed !== true) {
          throw new ForgeOpsError(
            'FORBIDDEN',
            'Current project authority and exact controlled source provenance are required.',
          );
        }
        const existing = await transaction.extractionRun.findFirst({
          where: { organizationId: write.organizationId, jobFingerprint: write.jobFingerprint },
        });
        if (existing) {
          if (
            existing.canonicalSourceArtifactId !== write.canonicalSourceArtifactId ||
            existing.documentRevisionId !== write.documentRevisionId ||
            existing.originalSourceFileSha256 !== write.originalSourceFileSha256 ||
            existing.canonicalContentSha256 !== write.canonicalContentSha256
          ) {
            throw new ForgeOpsError(
              'CONFLICT',
              'The extraction fingerprint is bound to different source provenance.',
            );
          }
          const candidates = await transaction.requirementCandidate.findMany({
            where: { organizationId: write.organizationId, extractionRunId: existing.id },
            orderBy: [{ ordinal: 'asc' }, { id: 'asc' }],
          });
          return {
            kind: 'EXISTING',
            run: toRun(existing as never),
            candidates: candidates.map((row) => toCandidate(row as never)),
          };
        }
        if (collision) throw collision;
        const row = await transaction.extractionRun.create({
          data: {
            id,
            organizationId: write.organizationId,
            documentRevisionId: write.documentRevisionId,
            canonicalSourceArtifactId: write.canonicalSourceArtifactId,
            originalSourceFileSha256: write.originalSourceFileSha256,
            canonicalContentSha256: write.canonicalContentSha256,
            jobFingerprint: write.jobFingerprint,
            contractVersion: write.contractVersion,
            jobType: write.jobType,
            rulePackName: write.rulePack.name,
            rulePackVersion: write.rulePack.version,
            rulePackDigest: write.rulePack.digest,
            analysisOptions: write.analysisOptions,
            providerKind: write.providerKind,
            state: 'PENDING',
            requestedByPersonId: write.actorPersonId,
            requestedSessionId: write.actorSessionId,
          },
        });
        const run = toRun(row as never);
        await this.audit.record(transaction, {
          organizationId: write.organizationId,
          actorPersonId: write.actorPersonId,
          actorSessionId: write.actorSessionId,
          action: 'tailoring.extraction_runs.requested',
          objectType: 'ExtractionRun',
          objectId: run.id,
          summary: `Requested extraction run for document revision ${run.documentRevisionId}`,
          details: {
            jobFingerprint: run.jobFingerprint,
            canonicalSourceArtifactId: run.canonicalSourceArtifactId,
            originalSourceFileSha256: run.originalSourceFileSha256,
            canonicalContentSha256: run.canonicalContentSha256,
            providerKind: run.providerKind,
            // No URLs, tokens, or callback material.
          },
        });
        return { kind: 'CREATED', run } as const;
      });
    try {
      return await execute();
    } catch (error) {
      // Concurrent create: revalidate authority in the winner-read transaction.
      if (!isUniqueViolation(error)) {
        throw error;
      }
      return execute(error);
    }
  }

  async markRunning(
    organizationId: string,
    extractionRunId: string,
    externalJobId: string,
  ): Promise<ExtractionRun | null> {
    const current = await this.prisma.extractionRun.findFirst({
      where: { organizationId, id: extractionRunId },
    });
    if (current === null) {
      return null;
    }
    if (isTerminalRunState(current.state as ExtractionRunState)) {
      return toRun(current as never);
    }
    const updated = await this.prisma.extractionRun.update({
      where: { id: extractionRunId },
      data: { state: 'RUNNING', externalJobId },
    });
    return toRun(updated as never);
  }

  async completeRun(write: CompleteExtractionRunWrite): Promise<CompleteExtractionRunResult> {
    const current = await this.findRun(write.organizationId, write.extractionRunId);
    if (current === null) {
      return { kind: 'NOT_FOUND' };
    }
    if (isTerminalRunState(current.run.state)) {
      return {
        kind: 'ALREADY_TERMINAL',
        run: current.run,
        candidates: current.candidates,
      };
    }

    const admission = admitProposedCandidates(write.canonicalBytes, write.proposals);
    if (admission.kind === 'SOURCE_TEXT_MISMATCH') {
      const failed = await this.failRun({
        organizationId: write.organizationId,
        extractionRunId: write.extractionRunId,
        failureCode: 'SOURCE_TEXT_MISMATCH',
        externalJobId: write.externalJobId,
        actorPersonId: write.actorPersonId,
        actorSessionId: write.actorSessionId,
      });
      if (failed === null) {
        return { kind: 'NOT_FOUND' };
      }
      return {
        kind: 'SOURCE_TEXT_MISMATCH',
        run: failed,
        ordinal: admission.ordinal,
        detail: admission.mismatch.detail,
      };
    }

    return this.prisma.$transaction(async (transaction) => {
      const persisted: RequirementCandidate[] = [];
      for (const [ordinal, proposal] of admission.candidates.entries()) {
        const candidateDigest = digestProposedCandidate(proposal);
        const row = await transaction.requirementCandidate.create({
          data: {
            id: uuidv7(),
            organizationId: write.organizationId,
            extractionRunId: write.extractionRunId,
            ordinal,
            candidateOrigin: 'MODEL_EXTRACTED',
            claimedSourceTag: proposal.claimedSourceTag,
            claimedVerbatimText: proposal.claimedVerbatimText,
            byteStart: proposal.byteStart,
            byteEnd: proposal.byteEnd,
            sourceModality: proposal.sourceModality,
            parentSourceTag: proposal.parentSourceTag,
            locatorPage: proposal.locator.page,
            locatorSection: proposal.locator.section,
            locatorAdditional: proposal.locator.additional,
            confidence: proposal.confidence,
            candidateDigest,
          },
        });
        persisted.push(toCandidate(row as never));
      }

      const candidateSetDigest = digestCandidateSet(
        persisted.map((candidate) => ({
          ordinal: candidate.ordinal,
          candidateDigest: candidate.candidateDigest,
        })),
      );

      const updated = await transaction.extractionRun.update({
        where: { id: write.extractionRunId },
        data: {
          state: 'SUCCEEDED',
          externalJobId: write.externalJobId,
          candidateSetDigest,
          completedAt: new Date(),
          failureCode: null,
        },
      });
      const run = toRun(updated as never);

      await this.audit.record(transaction, {
        organizationId: write.organizationId,
        actorPersonId: write.actorPersonId,
        actorSessionId: write.actorSessionId,
        action: 'tailoring.extraction_runs.completed',
        objectType: 'ExtractionRun',
        objectId: run.id,
        summary: `Completed extraction run with ${String(persisted.length)} verified candidates`,
        details: {
          candidateSetDigest,
          candidateCount: persisted.length,
          // Confidence values are never elevating authority here.
        },
      });

      return { kind: 'COMPLETED', run, candidates: persisted } as const;
    });
  }

  async failRun(write: FailExtractionRunWrite): Promise<ExtractionRun | null> {
    const current = await this.prisma.extractionRun.findFirst({
      where: { organizationId: write.organizationId, id: write.extractionRunId },
    });
    if (current === null) {
      return null;
    }
    if (isTerminalRunState(current.state as ExtractionRunState)) {
      return toRun(current as never);
    }

    return this.prisma.$transaction(async (transaction) => {
      const updated = await transaction.extractionRun.update({
        where: { id: write.extractionRunId },
        data: {
          state: 'FAILED',
          failureCode: write.failureCode,
          externalJobId: write.externalJobId,
          completedAt: new Date(),
        },
      });
      const run = toRun(updated as never);
      await this.audit.record(transaction, {
        organizationId: write.organizationId,
        actorPersonId: write.actorPersonId,
        actorSessionId: write.actorSessionId,
        action: 'tailoring.extraction_runs.failed',
        objectType: 'ExtractionRun',
        objectId: run.id,
        summary: `Extraction run failed: ${write.failureCode}`,
        details: { failureCode: write.failureCode },
      });
      return run;
    });
  }

  async cancelRun(
    organizationId: string,
    extractionRunId: string,
    actorPersonId: string,
    actorSessionId: string | null,
  ): Promise<ExtractionRun | null> {
    const current = await this.prisma.extractionRun.findFirst({
      where: { organizationId, id: extractionRunId },
    });
    if (current === null) {
      return null;
    }
    if (isTerminalRunState(current.state as ExtractionRunState)) {
      return toRun(current as never);
    }

    return this.prisma.$transaction(async (transaction) => {
      const updated = await transaction.extractionRun.update({
        where: { id: extractionRunId },
        data: {
          state: 'CANCELLED',
          completedAt: new Date(),
          failureCode: null,
        },
      });
      const run = toRun(updated as never);
      await this.audit.record(transaction, {
        organizationId,
        actorPersonId,
        actorSessionId,
        action: 'tailoring.extraction_runs.cancelled',
        objectType: 'ExtractionRun',
        objectId: run.id,
        summary: 'Cancelled extraction run',
        details: {},
      });
      return run;
    });
  }

  async findRunByCandidate(
    organizationId: string,
    requirementCandidateId: string,
  ): Promise<{ run: ExtractionRun; candidate: RequirementCandidate } | null> {
    const candidateRow = await this.prisma.requirementCandidate.findFirst({
      where: { organizationId, id: requirementCandidateId },
    });
    if (candidateRow === null) {
      return null;
    }
    const found = await this.findRun(organizationId, candidateRow.extractionRunId);
    if (found === null) {
      return null;
    }
    return {
      run: found.run,
      candidate: toCandidate(candidateRow as never),
    };
  }

  async listDispositions(
    organizationId: string,
    extractionRunId: string,
  ): Promise<RequirementCandidateDisposition[]> {
    const candidates = await this.listCandidates(organizationId, extractionRunId);
    if (candidates.length === 0) {
      return [];
    }
    const candidateIds = candidates.map((candidate) => candidate.id);
    const rows = await this.prisma.requirementCandidateDisposition.findMany({
      where: { organizationId, requirementCandidateId: { in: candidateIds } },
      orderBy: [{ disposedAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map((row) => toDisposition(row as never));
  }

  async findPromotion(
    organizationId: string,
    extractionRunId: string,
  ): Promise<ExtractionPromotion | null> {
    const row = await this.prisma.extractionPromotion.findFirst({
      where: { organizationId, extractionRunId },
    });
    return row === null ? null : toPromotion(row as never);
  }

  async recordDisposition(write: RecordDispositionWrite): Promise<RecordDispositionResult> {
    if (write.kind === 'REJECT' && (write.reason === null || write.reason.trim().length === 0)) {
      return { kind: 'REJECT_REASON_REQUIRED' };
    }

    const candidate = await this.prisma.requirementCandidate.findFirst({
      where: { organizationId: write.organizationId, id: write.requirementCandidateId },
    });
    if (candidate === null) {
      return { kind: 'NOT_FOUND' };
    }

    return this.prisma.$transaction(async (transaction) => {
      // Lock the run so a concurrent promote cannot race a new disposition into
      // the reviewed set after promotion has already projected the snapshot.
      await transaction.$executeRaw`
        SELECT extraction_run_id
          FROM extraction_runs
         WHERE organization_id = ${write.organizationId}::uuid
           AND extraction_run_id = ${candidate.extractionRunId}::uuid
         FOR UPDATE
      `;
      const run = await transaction.extractionRun.findFirst({
        where: { organizationId: write.organizationId, id: candidate.extractionRunId },
      });
      if (run === null) {
        return { kind: 'NOT_FOUND' } as const;
      }
      if (run.state !== 'SUCCEEDED') {
        return {
          kind: 'RUN_NOT_REVIEWABLE',
          runState: run.state as ExtractionRunState,
        } as const;
      }
      const existingAttestation = await transaction.extractionEmptyAttestation.findFirst({
        where: {
          organizationId: write.organizationId,
          extractionRunId: candidate.extractionRunId,
        },
      });
      if (existingAttestation !== null) {
        return { kind: 'ATTESTED_TERMINAL' } as const;
      }

      const row = await transaction.requirementCandidateDisposition.create({
        data: {
          id: uuidv7(),
          organizationId: write.organizationId,
          requirementCandidateId: write.requirementCandidateId,
          kind: write.kind,
          selectedByteStart: write.selectedByteStart,
          selectedByteEnd: write.selectedByteEnd,
          rederivedVerbatimText: write.rederivedVerbatimText,
          sourceTag: write.sourceTag,
          sourceModality: write.sourceModality,
          parentSourceTag: write.parentSourceTag,
          locatorPage: write.locator?.page ?? null,
          locatorSection: write.locator?.section ?? null,
          ...(write.locator === null ? {} : { locatorAdditional: write.locator.additional }),
          reason: write.reason,
          disposedByPersonId: write.actorPersonId,
          disposedSessionId: write.actorSessionId,
        },
      });
      const disposition = toDisposition(row as never);
      await this.audit.record(transaction, {
        organizationId: write.organizationId,
        actorPersonId: write.actorPersonId,
        actorSessionId: write.actorSessionId,
        action: 'tailoring.extraction_dispositions.recorded',
        objectType: 'RequirementCandidateDisposition',
        objectId: disposition.id,
        summary: `Recorded ${write.kind} disposition for candidate ${write.requirementCandidateId}`,
        details: {
          requirementCandidateId: write.requirementCandidateId,
          kind: write.kind,
          hasCorrectedSpan: write.selectedByteStart !== null && write.selectedByteEnd !== null,
          // Confidence never appears in disposition audit authority.
        },
      });
      return { kind: 'RECORDED', disposition } as const;
    });
  }

  async addHumanCandidate(write: AddHumanCandidateWrite): Promise<AddHumanCandidateResult> {
    return this.prisma.$transaction(async (transaction) => {
      await transaction.$executeRaw`
        SELECT extraction_run_id
          FROM extraction_runs
         WHERE organization_id = ${write.organizationId}::uuid
           AND extraction_run_id = ${write.extractionRunId}::uuid
         FOR UPDATE
      `;
      const run = await transaction.extractionRun.findFirst({
        where: { organizationId: write.organizationId, id: write.extractionRunId },
      });
      if (run === null) {
        return { kind: 'NOT_FOUND' } as const;
      }
      if (run.state !== 'SUCCEEDED') {
        return {
          kind: 'RUN_NOT_REVIEWABLE',
          runState: run.state as ExtractionRunState,
        } as const;
      }
      const existingAttestation = await transaction.extractionEmptyAttestation.findFirst({
        where: {
          organizationId: write.organizationId,
          extractionRunId: write.extractionRunId,
        },
      });
      if (existingAttestation !== null) {
        return { kind: 'ATTESTED_TERMINAL' } as const;
      }

      const existing = await transaction.requirementCandidate.findMany({
        where: { organizationId: write.organizationId, extractionRunId: write.extractionRunId },
        select: { ordinal: true },
      });
      const nextOrdinal =
        existing.length === 0 ? 0 : Math.max(...existing.map((candidate) => candidate.ordinal)) + 1;
      const candidateDigest = digestProposedCandidate(write.proposal);

      const row = await transaction.requirementCandidate.create({
        data: {
          id: uuidv7(),
          organizationId: write.organizationId,
          extractionRunId: write.extractionRunId,
          ordinal: nextOrdinal,
          candidateOrigin: 'HUMAN_ENTERED',
          claimedSourceTag: write.proposal.claimedSourceTag,
          claimedVerbatimText: write.proposal.claimedVerbatimText,
          byteStart: write.proposal.byteStart,
          byteEnd: write.proposal.byteEnd,
          sourceModality: write.proposal.sourceModality,
          parentSourceTag: write.proposal.parentSourceTag,
          locatorPage: write.proposal.locator.page,
          locatorSection: write.proposal.locator.section,
          locatorAdditional: write.proposal.locator.additional,
          confidence: write.proposal.confidence,
          candidateDigest,
        },
      });
      const candidate = toCandidate(row as never);
      await this.audit.record(transaction, {
        organizationId: write.organizationId,
        actorPersonId: write.actorPersonId,
        actorSessionId: write.actorSessionId,
        action: 'tailoring.extraction_runs.human_candidate_added',
        objectType: 'RequirementCandidate',
        objectId: candidate.id,
        summary: `Added human-entered candidate ${candidate.id} on extraction run ${write.extractionRunId}`,
        details: {
          extractionRunId: write.extractionRunId,
          ordinal: candidate.ordinal,
          byteStart: candidate.byteStart,
          byteEnd: candidate.byteEnd,
          candidateOrigin: 'HUMAN_ENTERED',
        },
      });
      return { kind: 'CREATED', candidate } as const;
    });
  }

  async findEmptyAttestation(
    organizationId: string,
    extractionRunId: string,
  ): Promise<ExtractionEmptyAttestation | null> {
    const row = await this.prisma.extractionEmptyAttestation.findFirst({
      where: { organizationId, extractionRunId },
    });
    return row === null ? null : toEmptyAttestation(row as never);
  }

  /**
   * Terminal empty-corpus attestation (Track B). Locks the run row; one per run.
   * Blocks further dispositions and human-adds.
   */
  async attestEmptyRun(write: AttestEmptyRunWrite): Promise<AttestEmptyRunResult> {
    return this.prisma.$transaction(async (transaction) => {
      await transaction.$executeRaw`
        SELECT extraction_run_id
          FROM extraction_runs
         WHERE organization_id = ${write.organizationId}::uuid
           AND extraction_run_id = ${write.extractionRunId}::uuid
         FOR UPDATE
      `;

      const runRow = await transaction.extractionRun.findFirst({
        where: { organizationId: write.organizationId, id: write.extractionRunId },
      });
      if (runRow === null) {
        return { kind: 'NOT_FOUND' } as const;
      }
      if (runRow.state !== 'SUCCEEDED') {
        return {
          kind: 'RUN_NOT_ATTESTABLE',
          runState: runRow.state as ExtractionRunState,
        } as const;
      }

      const existing = await transaction.extractionEmptyAttestation.findFirst({
        where: {
          organizationId: write.organizationId,
          extractionRunId: write.extractionRunId,
        },
      });
      if (existing !== null) {
        return {
          kind: 'ALREADY_ATTESTED',
          attestation: toEmptyAttestation(existing as never),
        } as const;
      }

      const candidateRows = await transaction.requirementCandidate.findMany({
        where: { organizationId: write.organizationId, extractionRunId: write.extractionRunId },
        orderBy: [{ ordinal: 'asc' }, { id: 'asc' }],
      });
      const candidates = candidateRows.map((row) => toCandidate(row as never));
      const dispositionRows = await transaction.requirementCandidateDisposition.findMany({
        where: {
          organizationId: write.organizationId,
          requirementCandidateId: { in: candidates.map((candidate) => candidate.id) },
        },
        orderBy: [{ disposedAt: 'asc' }, { id: 'asc' }],
      });
      const latest = latestDispositionByCandidate(
        dispositionRows.map((row) => toDisposition(row as never)),
      );
      if (!isEmptyCorpusReadyForAttestation(candidates, latest)) {
        return { kind: 'NOT_EMPTY_CORPUS' } as const;
      }

      const row = await transaction.extractionEmptyAttestation.create({
        data: {
          id: uuidv7(),
          organizationId: write.organizationId,
          extractionRunId: write.extractionRunId,
          rationale: write.rationale,
          attestedByPersonId: write.actorPersonId,
          attestedSessionId: write.actorSessionId,
        },
      });
      const attestation = toEmptyAttestation(row as never);
      await this.audit.record(transaction, {
        organizationId: write.organizationId,
        actorPersonId: write.actorPersonId,
        actorSessionId: write.actorSessionId,
        action: 'tailoring.extraction_runs.empty_attested',
        objectType: 'ExtractionEmptyAttestation',
        objectId: attestation.id,
        summary: `Recorded empty-corpus attestation for extraction run ${write.extractionRunId}`,
        details: {
          extractionRunId: write.extractionRunId,
          candidateCount: candidates.length,
        },
      });
      return { kind: 'ATTESTED', attestation } as const;
    });
  }

  /**
   * Atomic promotion: lock run → project → planRequirementImport → requirement
   * set + lineage + PROMOTED. Empty / all-REJECT requires empty attestation.
   * Concurrent/repeat promote yields one set.
   */
  async promoteRun(write: {
    organizationId: string;
    extractionRunId: string;
    actorPersonId: string;
    actorSessionId: string | null;
  }): Promise<PromoteExtractionRunResult> {
    return this.prisma.$transaction(async (transaction) => {
      await transaction.$executeRaw`
        SELECT extraction_run_id
          FROM extraction_runs
         WHERE organization_id = ${write.organizationId}::uuid
           AND extraction_run_id = ${write.extractionRunId}::uuid
         FOR UPDATE
      `;

      const runRow = await transaction.extractionRun.findFirst({
        where: { organizationId: write.organizationId, id: write.extractionRunId },
      });
      if (runRow === null) {
        return { kind: 'NOT_FOUND' } as const;
      }
      const run = toRun(runRow as never);

      const existingPromotion = await transaction.extractionPromotion.findFirst({
        where: { organizationId: write.organizationId, extractionRunId: write.extractionRunId },
      });
      if (existingPromotion !== null || run.state === 'PROMOTED') {
        if (existingPromotion === null) {
          return { kind: 'NOT_FOUND' } as const;
        }
        const promotion = toPromotion(existingPromotion as never);
        const set = await transaction.requirementSet.findFirst({
          where: { organizationId: write.organizationId, id: promotion.requirementSetId },
          select: { requirementCount: true },
        });
        return {
          kind: 'ALREADY_PROMOTED',
          run: run.state === 'PROMOTED' ? run : toRun({ ...runRow, state: 'PROMOTED' } as never),
          promotion,
          requirementSetId: promotion.requirementSetId,
          importedCount: set?.requirementCount ?? 0,
          alreadyPromoted: true,
        } as const;
      }

      if (run.state !== 'SUCCEEDED') {
        return { kind: 'RUN_NOT_READY', runState: run.state } as const;
      }

      const candidateRows = await transaction.requirementCandidate.findMany({
        where: { organizationId: write.organizationId, extractionRunId: write.extractionRunId },
        orderBy: [{ ordinal: 'asc' }, { id: 'asc' }],
      });
      const candidates = candidateRows.map((row) => toCandidate(row as never));
      const dispositionRows = await transaction.requirementCandidateDisposition.findMany({
        where: {
          organizationId: write.organizationId,
          requirementCandidateId: { in: candidates.map((candidate) => candidate.id) },
        },
        orderBy: [{ disposedAt: 'asc' }, { id: 'asc' }],
      });
      const dispositions = dispositionRows.map((row) => toDisposition(row as never));
      const latest = latestDispositionByCandidate(dispositions);
      const unresolved = unresolvedCandidateIds(candidates, latest);
      if (unresolved.length > 0) {
        return { kind: 'UNRESOLVED', unresolvedCandidateIds: unresolved } as const;
      }

      const projection = projectCandidatesToImportRows(candidates, latest);
      // Unresolved set was already refused above; projection is complete.

      const isEmptyPromotion = projection.lineage.length === 0;
      let emptyAttestationId: string | null = null;
      if (isEmptyPromotion) {
        const attestation = await transaction.extractionEmptyAttestation.findFirst({
          where: {
            organizationId: write.organizationId,
            extractionRunId: write.extractionRunId,
          },
        });
        if (attestation === null) {
          return { kind: 'EMPTY_ATTESTATION_REQUIRED' } as const;
        }
        emptyAttestationId = attestation.id;
      }

      const plan = planRequirementImport(projection.rows);
      if (!plan.accepted) {
        return { kind: 'IMPORT_REFUSED', problems: plan.problems } as const;
      }

      const promotionFingerprint = sha256Hex(
        JSON.stringify({
          extractionRunId: write.extractionRunId,
          candidateSetDigest: run.candidateSetDigest,
          lineage: projection.lineage,
          rows: projection.rows,
          emptyAttestationId,
        }),
      );

      const requirementSetId = uuidv7();
      const promotionId = uuidv7();
      const provenanceByOrdinal = new Map<number, CandidateOrigin>();
      for (const [index, link] of projection.lineage.entries()) {
        provenanceByOrdinal.set(index, link.provenance);
      }

      const idsByOrdinal = new Map<number, string>();
      for (const item of plan.requirements) {
        idsByOrdinal.set(item.ordinal, uuidv7());
      }

      const insertRows = parentFirst(plan.requirements).map((item) => ({
        id: requiredId(idsByOrdinal, item.ordinal),
        organizationId: write.organizationId,
        requirementSetId,
        documentRevisionId: run.documentRevisionId,
        sourceTag: item.row.sourceTag,
        verbatimText: item.row.verbatimText,
        sourceModality: item.row.sourceModality,
        locatorPage: item.row.page,
        locatorSection: item.row.section,
        locatorAdditional: item.row.additional,
        parentId: item.parentOrdinal === null ? null : requiredId(idsByOrdinal, item.parentOrdinal),
        ordinal: item.ordinal,
        provenance: provenanceByOrdinal.get(item.ordinal) as 'MODEL_EXTRACTED' | 'HUMAN_ENTERED',
      }));

      await transaction.requirementSet.create({
        data: {
          id: requirementSetId,
          organizationId: write.organizationId,
          documentRevisionId: run.documentRevisionId,
          // A promoted set still traces to the source file, not to this
          // projection's fingerprint. The fingerprint remains on the
          // ExtractionPromotion as a separate replay identity.
          sourceFileSha256: run.originalSourceFileSha256,
          sourceFileName: `extraction-run-${write.extractionRunId}.promoted`,
          ingestionOrigin: 'EXTRACTION_PROMOTION',
          importedByPersonId: write.actorPersonId,
          requirementCount: insertRows.length,
        },
      });
      if (insertRows.length > 0) {
        await transaction.sourceRequirement.createMany({ data: insertRows });
      }

      // Links carry the immutable promotion identity. Insert the parent before
      // links so the database can enforce the composite lineage foreign key.
      const promotionRow = await transaction.extractionPromotion.create({
        data: {
          id: promotionId,
          organizationId: write.organizationId,
          extractionRunId: write.extractionRunId,
          requirementSetId,
          documentRevisionId: run.documentRevisionId,
          emptyAttestationId,
          promotedByPersonId: write.actorPersonId,
          promotedSessionId: write.actorSessionId,
          promotionFingerprint,
        },
      });

      for (const [index, link] of projection.lineage.entries()) {
        await transaction.extractionPromotionLink.create({
          data: {
            id: uuidv7(),
            organizationId: write.organizationId,
            extractionPromotionId: promotionId,
            extractionRunId: write.extractionRunId,
            requirementSetId,
            documentRevisionId: run.documentRevisionId,
            sourceRequirementId: requiredId(idsByOrdinal, index),
            requirementCandidateId: link.candidateId,
            requirementCandidateDispositionId: link.dispositionId,
          },
        });
      }

      const promotedRunRow = await transaction.extractionRun.update({
        where: { id: write.extractionRunId },
        data: { state: 'PROMOTED' },
      });

      await this.audit.record(transaction, {
        organizationId: write.organizationId,
        actorPersonId: write.actorPersonId,
        actorSessionId: write.actorSessionId,
        action: 'tailoring.extraction_runs.promoted',
        objectType: 'ExtractionRun',
        objectId: write.extractionRunId,
        summary: `Promoted extraction run to requirement set ${requirementSetId}`,
        details: {
          requirementSetId,
          promotionId,
          promotionFingerprint,
          importedCount: insertRows.length,
          rejectedCount: candidates.length - projection.lineage.length,
          emptyAttestationId,
          emptyPromotion: isEmptyPromotion,
        },
      });

      return {
        kind: 'PROMOTED',
        run: toRun(promotedRunRow as never),
        promotion: toPromotion(promotionRow as never),
        requirementSetId,
        importedCount: insertRows.length,
        alreadyPromoted: false,
      } as const;
    });
  }

  /**
   * Service helper: re-derive corrected span text. Caller never supplies wording.
   */
  rederiveSpanForDisposition(
    canonicalBytes: Uint8Array,
    selectedByteStart: number,
    selectedByteEnd: number,
  ): ReturnType<typeof rederiveCorrectedSpan> {
    return rederiveCorrectedSpan({
      canonicalBytes,
      selectedByteStart,
      selectedByteEnd,
    });
  }
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  );
}
