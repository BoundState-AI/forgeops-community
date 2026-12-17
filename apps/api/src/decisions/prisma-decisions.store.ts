// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import {
  DecisionSchema,
  DecisionRevisionSchema,
  DecisionAlternativeSchema,
  DecisionConsultedParticipantSchema,
  formatDecisionDisplayId,
  type Decision,
  type DecisionRevision,
  type DecisionAlternative,
  type DecisionConsultedParticipant,
} from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import { AuditService } from '../audit/audit.service';
import { ForgeOpsError } from '../common/http/forgeops-error';
import { Prisma, PrismaService } from '../infrastructure/database/prisma.service';
import type { DecisionSuggestionAnchor, DecisionsStore } from './decisions.store';

type DecisionPrisma = Pick<
  PrismaService,
  | '$transaction'
  | '$queryRaw'
  | 'decision'
  | 'decisionRevision'
  | 'decisionAlternative'
  | 'decisionConsultedParticipant'
  | 'decisionSequence'
  | 'activityEvent'
>;

function isAiProposalUniqueViolation(error: unknown): boolean {
  if (
    typeof error !== 'object' ||
    error === null ||
    (error as { code?: unknown }).code !== 'P2002'
  ) {
    return false;
  }
  const target = (error as { meta?: { target?: unknown } }).meta?.target;
  return JSON.stringify(target ?? '')
    .toLowerCase()
    .includes('originating_ai_proposal');
}

function mapDecision(row: {
  id: string;
  organizationId: string;
  projectId: string;
  displayId: string;
  createdByPersonId: string;
  createdAt: Date;
}): Decision {
  return DecisionSchema.parse({
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    displayId: row.displayId,
    createdByPersonId: row.createdByPersonId,
    createdAt: row.createdAt.toISOString(),
  });
}

function mapRevision(row: {
  id: string;
  organizationId: string;
  decisionId: string;
  revisionNumber: number;
  question: string;
  context: string | null;
  constraints: string | null;
  selectedOption: string;
  rationale: string;
  evidenceSummary: string | null;
  dissentOrUncertainty: string | null;
  decisionOwnerPersonId: string;
  decisionAuthorityPersonId: string;
  decisionDate: Date;
  reconsiderationTrigger: string | null;
  reviewDate: Date | null;
  recordedByPersonId: string;
  predecessorRevisionId: string | null;
  originatingAiExecutionRecordId: string | null;
  originatingAiProposalId: string | null;
  createdAt: Date;
}): DecisionRevision {
  return DecisionRevisionSchema.parse({
    id: row.id,
    organizationId: row.organizationId,
    decisionId: row.decisionId,
    revisionNumber: row.revisionNumber,
    question: row.question,
    context: row.context,
    constraints: row.constraints,
    selectedOption: row.selectedOption,
    rationale: row.rationale,
    evidenceSummary: row.evidenceSummary,
    dissentOrUncertainty: row.dissentOrUncertainty,
    decisionOwnerPersonId: row.decisionOwnerPersonId,
    decisionAuthorityPersonId: row.decisionAuthorityPersonId,
    decisionDate: row.decisionDate.toISOString(),
    reconsiderationTrigger: row.reconsiderationTrigger,
    reviewDate: row.reviewDate ? row.reviewDate.toISOString() : null,
    recordedByPersonId: row.recordedByPersonId,
    predecessorRevisionId: row.predecessorRevisionId,
    originatingAiExecutionRecordId: row.originatingAiExecutionRecordId,
    originatingAiProposalId: row.originatingAiProposalId,
    createdAt: row.createdAt.toISOString(),
  });
}

function mapAlternative(row: {
  id: string;
  organizationId: string;
  decisionRevisionId: string;
  ordinal: number;
  label: string;
  description: string | null;
  selected: boolean;
}): DecisionAlternative {
  return DecisionAlternativeSchema.parse({
    id: row.id,
    organizationId: row.organizationId,
    decisionRevisionId: row.decisionRevisionId,
    ordinal: row.ordinal,
    label: row.label,
    description: row.description,
    selected: row.selected,
  });
}

function mapConsulted(row: {
  id: string;
  organizationId: string;
  decisionRevisionId: string;
  personId: string;
}): DecisionConsultedParticipant {
  return DecisionConsultedParticipantSchema.parse({
    id: row.id,
    organizationId: row.organizationId,
    decisionRevisionId: row.decisionRevisionId,
    personId: row.personId,
  });
}

@Injectable()
export class PrismaDecisionsStore implements DecisionsStore {
  constructor(
    @Inject(PrismaService) private readonly prisma: DecisionPrisma,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async createRootAndFirstRevision(
    params: Parameters<DecisionsStore['createRootAndFirstRevision']>[0],
  ): Promise<{
    decision: Decision;
    revision: DecisionRevision;
    alternatives: DecisionAlternative[];
    consultedParticipants: DecisionConsultedParticipant[];
  }> {
    const decisionId = uuidv7();
    const revisionId = uuidv7();

    try {
      return await this.prisma.$transaction(async (tx) => {
        if (
          params.originatingAiProposalId !== undefined &&
          params.originatingAiProposalId !== null
        ) {
          const proposals = await tx.$queryRaw<
            Array<{
              aiExecutionRecordId: string;
              acceptedRevisionId: string | null;
              rejectionId: string | null;
            }>
          >(Prisma.sql`
          SELECT proposal.ai_execution_record_id AS "aiExecutionRecordId",
                 revision.decision_revision_id AS "acceptedRevisionId",
                 rejection.ai_draft_proposal_rejection_id AS "rejectionId"
            FROM ai_draft_proposals proposal
            LEFT JOIN decision_revisions revision
              ON revision.organization_id = proposal.organization_id
             AND revision.originating_ai_proposal_id = proposal.ai_draft_proposal_id
            LEFT JOIN ai_draft_proposal_rejections rejection
              ON rejection.organization_id = proposal.organization_id
             AND rejection.ai_draft_proposal_id = proposal.ai_draft_proposal_id
           WHERE proposal.organization_id = ${params.organizationId}::uuid
             AND proposal.ai_draft_proposal_id = ${params.originatingAiProposalId}::uuid
           FOR UPDATE OF proposal
        `);
          const proposal = proposals[0];
          if (
            !proposal ||
            proposal.acceptedRevisionId !== null ||
            proposal.rejectionId !== null ||
            params.originatingAiExecutionRecordId !== proposal.aiExecutionRecordId
          ) {
            throw new ForgeOpsError('VERSION_CONFLICT', 'The AI proposal is no longer acceptable.');
          }
        }

        await tx.decisionSequence.upsert({
          where: { organizationId: params.organizationId },
          create: { organizationId: params.organizationId, nextValue: 1 },
          update: {},
        });
        const seq = await tx.decisionSequence.update({
          where: { organizationId: params.organizationId },
          data: { nextValue: { increment: 1 } },
        });
        const sequenceNumber = seq.nextValue - 1;
        const displayId = formatDecisionDisplayId(sequenceNumber);

        const decisionRow = await tx.decision.create({
          data: {
            id: decisionId,
            organizationId: params.organizationId,
            projectId: params.projectId,
            displayId,
            sequenceNumber,
            createdByPersonId: params.createdByPersonId,
            createdBySessionId: params.actorSessionId ?? null,
          },
        });

        const revisionRow = await tx.decisionRevision.create({
          data: {
            id: revisionId,
            organizationId: params.organizationId,
            decisionId,
            revisionNumber: 1,
            question: params.question,
            context: params.context,
            constraints: params.constraints,
            selectedOption: params.selectedOption,
            rationale: params.rationale,
            evidenceSummary: params.evidenceSummary,
            dissentOrUncertainty: params.dissentOrUncertainty,
            decisionOwnerPersonId: params.decisionOwnerPersonId,
            decisionAuthorityPersonId: params.decisionAuthorityPersonId,
            decisionDate: params.decisionDate,
            reconsiderationTrigger: params.reconsiderationTrigger,
            reviewDate: params.reviewDate ?? null,
            recordedByPersonId: params.recordedByPersonId,
            recordedBySessionId: params.actorSessionId ?? null,
            predecessorRevisionId: null,
            originatingAiExecutionRecordId: params.originatingAiExecutionRecordId ?? null,
            originatingAiProposalId: params.originatingAiProposalId ?? null,
          },
        });

        const alternatives: DecisionAlternative[] = [];
        for (const [ordinal, alternative] of params.alternatives.entries()) {
          const altRow = await tx.decisionAlternative.create({
            data: {
              id: uuidv7(),
              organizationId: params.organizationId,
              decisionRevisionId: revisionId,
              ordinal,
              label: alternative.label,
              description: alternative.description,
              selected: alternative.selected,
            },
          });
          alternatives.push(mapAlternative(altRow));
        }

        const consulted: DecisionConsultedParticipant[] = [];
        for (const pid of params.consultedPersonIds) {
          const cpRow = await tx.decisionConsultedParticipant.create({
            data: {
              id: uuidv7(),
              organizationId: params.organizationId,
              decisionRevisionId: revisionId,
              personId: pid,
            },
          });
          consulted.push(mapConsulted(cpRow));
        }

        await this.audit.record(tx, {
          organizationId: params.organizationId,
          actorPersonId: params.createdByPersonId,
          actorSessionId: params.actorSessionId,
          action: 'decision.create',
          objectType: 'Decision',
          objectId: decisionId,
          summary: `Created decision ${displayId}`,
          details: { projectId: params.projectId, displayId },
        });

        await this.audit.record(tx, {
          organizationId: params.organizationId,
          actorPersonId: params.recordedByPersonId,
          actorSessionId: params.actorSessionId,
          action: 'decision.revise',
          objectType: 'DecisionRevision',
          objectId: revisionId,
          summary: `Created decision revision 1 for ${displayId}`,
          details: {
            decisionId,
            revisionNumber: 1,
            originatingAiExecutionRecordId: params.originatingAiExecutionRecordId ?? null,
            originatingAiProposalId: params.originatingAiProposalId ?? null,
          },
        });

        return {
          decision: mapDecision(decisionRow),
          revision: mapRevision(revisionRow),
          alternatives,
          consultedParticipants: consulted,
        };
      });
    } catch (error) {
      if (isAiProposalUniqueViolation(error)) {
        throw new ForgeOpsError('VERSION_CONFLICT', 'The AI proposal was already accepted.');
      }
      throw error;
    }
  }

  async appendRevision(params: Parameters<DecisionsStore['appendRevision']>[0]): Promise<{
    revision: DecisionRevision;
    alternatives: DecisionAlternative[];
    consultedParticipants: DecisionConsultedParticipant[];
  }> {
    const revisionId = uuidv7();

    return this.prisma.$transaction(async (tx) => {
      const roots = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT decision_id AS id
          FROM decisions
         WHERE organization_id = ${params.organizationId}::uuid
           AND decision_id = ${params.decisionId}::uuid
         FOR UPDATE
      `);
      if (!roots[0]) {
        throw new ForgeOpsError('NOT_FOUND', 'The decision was not found.');
      }

      const predecessor = await tx.decisionRevision.findFirst({
        where: {
          organizationId: params.organizationId,
          decisionId: params.decisionId,
        },
        orderBy: { revisionNumber: 'desc' },
        select: { id: true, revisionNumber: true },
      });
      if (
        !predecessor ||
        predecessor.id !== params.predecessorRevisionId ||
        predecessor.revisionNumber + 1 !== params.expectedRevisionNumber
      ) {
        throw new ForgeOpsError('CONFLICT', 'The decision revision predecessor is stale.');
      }

      const revisionRow = await tx.decisionRevision.create({
        data: {
          id: revisionId,
          organizationId: params.organizationId,
          decisionId: params.decisionId,
          revisionNumber: params.expectedRevisionNumber,
          question: params.question,
          context: params.context,
          constraints: params.constraints,
          selectedOption: params.selectedOption,
          rationale: params.rationale,
          evidenceSummary: params.evidenceSummary,
          dissentOrUncertainty: params.dissentOrUncertainty,
          decisionOwnerPersonId: params.decisionOwnerPersonId,
          decisionAuthorityPersonId: params.decisionAuthorityPersonId,
          decisionDate: params.decisionDate,
          reconsiderationTrigger: params.reconsiderationTrigger,
          reviewDate: params.reviewDate ?? null,
          recordedByPersonId: params.recordedByPersonId,
          recordedBySessionId: params.actorSessionId ?? null,
          predecessorRevisionId: params.predecessorRevisionId,
        },
      });

      const alternatives: DecisionAlternative[] = [];
      for (const [ordinal, alternative] of params.alternatives.entries()) {
        const altRow = await tx.decisionAlternative.create({
          data: {
            id: uuidv7(),
            organizationId: params.organizationId,
            decisionRevisionId: revisionId,
            ordinal,
            label: alternative.label,
            description: alternative.description,
            selected: alternative.selected,
          },
        });
        alternatives.push(mapAlternative(altRow));
      }

      const consulted: DecisionConsultedParticipant[] = [];
      for (const pid of params.consultedPersonIds) {
        const cpRow = await tx.decisionConsultedParticipant.create({
          data: {
            id: uuidv7(),
            organizationId: params.organizationId,
            decisionRevisionId: revisionId,
            personId: pid,
          },
        });
        consulted.push(mapConsulted(cpRow));
      }

      await this.audit.record(tx, {
        organizationId: params.organizationId,
        actorPersonId: params.recordedByPersonId,
        actorSessionId: params.actorSessionId,
        action: 'decision.revise',
        objectType: 'DecisionRevision',
        objectId: revisionId,
        summary: `Created decision revision ${params.expectedRevisionNumber}`,
        details: { decisionId: params.decisionId, revisionNumber: params.expectedRevisionNumber },
      });

      return {
        revision: mapRevision(revisionRow),
        alternatives,
        consultedParticipants: consulted,
      };
    });
  }

  async listByProject(organizationId: string, projectId: string): Promise<Decision[]> {
    const rows = await this.prisma.decision.findMany({
      where: { organizationId, projectId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    return rows.map((r) =>
      mapDecision({
        id: r.id,
        organizationId: r.organizationId,
        projectId: r.projectId,
        displayId: r.displayId,
        createdByPersonId: r.createdByPersonId,
        createdAt: r.createdAt,
      }),
    );
  }

  async listSuggestionAnchors(
    organizationId: string,
    projectId: string,
  ): Promise<readonly DecisionSuggestionAnchor[]> {
    const rows = await this.prisma.decision.findMany({
      where: { organizationId, projectId },
      include: {
        revisions: {
          orderBy: { revisionNumber: 'desc' },
          take: 1,
          select: { id: true, revisionNumber: true, question: true },
        },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 10,
    });
    return rows.flatMap((row) => {
      const revision = row.revisions[0];
      return revision
        ? [
            {
              id: row.id,
              displayId: row.displayId,
              projectId: row.projectId,
              revisionId: revision.id,
              revisionNumber: revision.revisionNumber,
              question: revision.question,
            },
          ]
        : [];
    });
  }

  async load(
    organizationId: string,
    decisionId: string,
  ): Promise<{
    decision: Decision;
    revisions: DecisionRevision[];
    alternatives: DecisionAlternative[];
    consultedParticipants: DecisionConsultedParticipant[];
  } | null> {
    const decisionRow = await this.prisma.decision.findFirst({
      where: { organizationId, id: decisionId },
    });
    if (!decisionRow) return null;

    const revisionRows = await this.prisma.decisionRevision.findMany({
      where: { organizationId, decisionId },
      orderBy: { revisionNumber: 'asc' },
    });
    const revisions = revisionRows.map(mapRevision);

    const altRows = await this.prisma.decisionAlternative.findMany({
      where: { organizationId, decisionRevisionId: { in: revisions.map((r) => r.id) } },
      orderBy: [{ decisionRevisionId: 'asc' }, { ordinal: 'asc' }],
    });
    const alternatives = altRows.map(mapAlternative);

    const cpRows = await this.prisma.decisionConsultedParticipant.findMany({
      where: { organizationId, decisionRevisionId: { in: revisions.map((r) => r.id) } },
      orderBy: [{ decisionRevisionId: 'asc' }, { personId: 'asc' }],
    });
    const consulted = cpRows.map(mapConsulted);

    return {
      decision: mapDecision({
        id: decisionRow.id,
        organizationId: decisionRow.organizationId,
        projectId: decisionRow.projectId,
        displayId: decisionRow.displayId,
        createdByPersonId: decisionRow.createdByPersonId,
        createdAt: decisionRow.createdAt,
      }),
      revisions,
      alternatives,
      consultedParticipants: consulted,
    };
  }
}
