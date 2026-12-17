// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import {
  RiskSchema,
  RiskRevisionSchema,
  formatRiskDisplayId,
  computeRiskScore,
  type Risk,
  type RiskRevision,
} from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import { AuditService } from '../audit/audit.service';
import { ForgeOpsError } from '../common/http/forgeops-error';
import { Prisma, PrismaService } from '../infrastructure/database/prisma.service';
import type { RisksStore } from './risks.store';

type RiskPrisma = Pick<
  PrismaService,
  '$transaction' | '$queryRaw' | 'risk' | 'riskRevision' | 'riskSequence' | 'activityEvent'
>;

function mapRisk(row: {
  id: string;
  organizationId: string;
  projectId: string;
  displayId: string;
  createdByPersonId: string;
  createdAt: Date;
}): Risk {
  return RiskSchema.parse({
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
  riskId: string;
  revisionNumber: number;
  title: string;
  description: string;
  cause: string;
  event: string;
  consequence: string;
  likelihood: number;
  severity: number;
  detectability: number | null;
  riskScore: number;
  mitigationOwnerPersonId: string;
  mitigationPlan: string;
  residualLikelihood: number | null;
  residualSeverity: number | null;
  residualScore: number | null;
  reviewDate: Date;
  state: 'OPEN' | 'MITIGATING' | 'ACCEPTED' | 'CLOSED';
  rationale: string;
  recordedByPersonId: string;
  predecessorRevisionId: string | null;
  createdAt: Date;
}): RiskRevision {
  return RiskRevisionSchema.parse({
    id: row.id,
    organizationId: row.organizationId,
    riskId: row.riskId,
    revisionNumber: row.revisionNumber,
    title: row.title,
    description: row.description,
    cause: row.cause,
    event: row.event,
    consequence: row.consequence,
    likelihood: row.likelihood,
    severity: row.severity,
    detectability: row.detectability,
    riskScore: row.riskScore,
    mitigationOwnerPersonId: row.mitigationOwnerPersonId,
    mitigationPlan: row.mitigationPlan,
    residualLikelihood: row.residualLikelihood,
    residualSeverity: row.residualSeverity,
    residualScore: row.residualScore,
    reviewDate: row.reviewDate.toISOString(),
    state: row.state,
    rationale: row.rationale,
    recordedByPersonId: row.recordedByPersonId,
    predecessorRevisionId: row.predecessorRevisionId,
    createdAt: row.createdAt.toISOString(),
  });
}

@Injectable()
export class PrismaRisksStore implements RisksStore {
  constructor(
    @Inject(PrismaService) private readonly prisma: RiskPrisma,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async createRootAndFirstRevision(
    params: Parameters<RisksStore['createRootAndFirstRevision']>[0],
  ): Promise<{
    risk: Risk;
    revision: RiskRevision;
  }> {
    const riskId = uuidv7();
    const revisionId = uuidv7();

    return this.prisma.$transaction(async (tx) => {
      await tx.riskSequence.upsert({
        where: { organizationId: params.organizationId },
        create: { organizationId: params.organizationId, nextValue: 1 },
        update: {},
      });
      const seq = await tx.riskSequence.update({
        where: { organizationId: params.organizationId },
        data: { nextValue: { increment: 1 } },
      });
      const sequenceNumber = seq.nextValue - 1;
      const displayId = formatRiskDisplayId(sequenceNumber);

      const riskScore = computeRiskScore(params.likelihood, params.severity);
      const residualScore =
        params.residualLikelihood != null && params.residualSeverity != null
          ? computeRiskScore(params.residualLikelihood, params.residualSeverity)
          : null;

      const riskRow = await tx.risk.create({
        data: {
          id: riskId,
          organizationId: params.organizationId,
          projectId: params.projectId,
          displayId,
          sequenceNumber,
          createdByPersonId: params.createdByPersonId,
          createdBySessionId: params.actorSessionId ?? null,
        },
      });

      const revisionRow = await tx.riskRevision.create({
        data: {
          id: revisionId,
          organizationId: params.organizationId,
          riskId,
          revisionNumber: 1,
          title: params.title,
          description: params.description,
          cause: params.cause,
          event: params.event,
          consequence: params.consequence,
          likelihood: params.likelihood,
          severity: params.severity,
          detectability: params.detectability,
          riskScore,
          mitigationOwnerPersonId: params.mitigationOwnerPersonId,
          mitigationPlan: params.mitigationPlan,
          residualLikelihood: params.residualLikelihood,
          residualSeverity: params.residualSeverity,
          residualScore,
          reviewDate: params.reviewDate,
          state: params.state,
          rationale: params.rationale,
          recordedByPersonId: params.recordedByPersonId,
          recordedBySessionId: params.actorSessionId ?? null,
          predecessorRevisionId: null,
        },
      });

      await this.audit.record(tx, {
        organizationId: params.organizationId,
        actorPersonId: params.createdByPersonId,
        actorSessionId: params.actorSessionId,
        action: 'risk.create',
        objectType: 'Risk',
        objectId: riskId,
        summary: `Created risk ${displayId}`,
        details: { projectId: params.projectId, displayId },
      });

      await this.audit.record(tx, {
        organizationId: params.organizationId,
        actorPersonId: params.recordedByPersonId,
        actorSessionId: params.actorSessionId,
        action: 'risk.revise',
        objectType: 'RiskRevision',
        objectId: revisionId,
        summary: `Created risk revision 1 for ${displayId}`,
        details: { riskId, revisionNumber: 1 },
      });

      return {
        risk: mapRisk(riskRow),
        revision: mapRevision(revisionRow),
      };
    });
  }

  async appendRevision(params: Parameters<RisksStore['appendRevision']>[0]): Promise<RiskRevision> {
    const revisionId = uuidv7();

    return this.prisma.$transaction(async (tx) => {
      const roots = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT risk_id AS id
          FROM risks
         WHERE organization_id = ${params.organizationId}::uuid
           AND risk_id = ${params.riskId}::uuid
         FOR UPDATE
      `);
      if (!roots[0]) {
        throw new ForgeOpsError('NOT_FOUND', 'The risk was not found.');
      }

      const predecessor = await tx.riskRevision.findFirst({
        where: {
          organizationId: params.organizationId,
          riskId: params.riskId,
        },
        orderBy: { revisionNumber: 'desc' },
        select: { id: true, revisionNumber: true },
      });
      if (
        !predecessor ||
        predecessor.id !== params.predecessorRevisionId ||
        predecessor.revisionNumber + 1 !== params.expectedRevisionNumber
      ) {
        throw new ForgeOpsError('CONFLICT', 'The risk revision predecessor is stale.');
      }

      const riskScore = computeRiskScore(params.likelihood, params.severity);
      const residualScore =
        params.residualLikelihood != null && params.residualSeverity != null
          ? computeRiskScore(params.residualLikelihood, params.residualSeverity)
          : null;

      const revisionRow = await tx.riskRevision.create({
        data: {
          id: revisionId,
          organizationId: params.organizationId,
          riskId: params.riskId,
          revisionNumber: params.expectedRevisionNumber,
          title: params.title,
          description: params.description,
          cause: params.cause,
          event: params.event,
          consequence: params.consequence,
          likelihood: params.likelihood,
          severity: params.severity,
          detectability: params.detectability,
          riskScore,
          mitigationOwnerPersonId: params.mitigationOwnerPersonId,
          mitigationPlan: params.mitigationPlan,
          residualLikelihood: params.residualLikelihood,
          residualSeverity: params.residualSeverity,
          residualScore,
          reviewDate: params.reviewDate,
          state: params.state,
          rationale: params.rationale,
          recordedByPersonId: params.recordedByPersonId,
          recordedBySessionId: params.actorSessionId ?? null,
          predecessorRevisionId: params.predecessorRevisionId,
        },
      });

      await this.audit.record(tx, {
        organizationId: params.organizationId,
        actorPersonId: params.recordedByPersonId,
        actorSessionId: params.actorSessionId,
        action: 'risk.revise',
        objectType: 'RiskRevision',
        objectId: revisionId,
        summary: `Created risk revision ${params.expectedRevisionNumber}`,
        details: { riskId: params.riskId, revisionNumber: params.expectedRevisionNumber },
      });

      return mapRevision(revisionRow);
    });
  }

  async listByProject(
    organizationId: string,
    projectId: string,
    state?: 'OPEN' | 'MITIGATING' | 'ACCEPTED' | 'CLOSED',
  ): Promise<Risk[]> {
    const rows = await this.prisma.risk.findMany({
      where: {
        organizationId,
        projectId,
        ...(state ? { revisions: { some: { state, successor: null } } } : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    return rows.map((r) =>
      mapRisk({
        id: r.id,
        organizationId: r.organizationId,
        projectId: r.projectId,
        displayId: r.displayId,
        createdByPersonId: r.createdByPersonId,
        createdAt: r.createdAt,
      }),
    );
  }

  async load(
    organizationId: string,
    riskId: string,
  ): Promise<{
    risk: Risk;
    revisions: RiskRevision[];
  } | null> {
    const riskRow = await this.prisma.risk.findFirst({
      where: { organizationId, id: riskId },
    });
    if (!riskRow) return null;

    const revisionRows = await this.prisma.riskRevision.findMany({
      where: { organizationId, riskId },
      orderBy: { revisionNumber: 'asc' },
    });

    return {
      risk: mapRisk({
        id: riskRow.id,
        organizationId: riskRow.organizationId,
        projectId: riskRow.projectId,
        displayId: riskRow.displayId,
        createdByPersonId: riskRow.createdByPersonId,
        createdAt: riskRow.createdAt,
      }),
      revisions: revisionRows.map(mapRevision),
    };
  }
}
