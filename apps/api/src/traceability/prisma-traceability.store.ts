// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import {
  TraceabilityReportArtifactFormatSchema,
  TraceabilityReportArtifactSchema,
  TraceabilityReportListItemSchema,
  TraceabilityReportSchema,
  TraceabilityReportSnapshotV1Schema,
  traceabilitySnapshotCanonicalJson,
  type TraceabilityReport,
  type TraceabilityReportArtifact,
  type TraceabilityReportArtifactFormat,
  type TraceabilityReportListItem,
  type TraceabilityReportSnapshotV1,
} from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import { AuditService } from '../audit/audit.service';
import { ForgeOpsError } from '../common/http/forgeops-error';
import { PrismaService } from '../infrastructure/database/prisma.service';
import type { Prisma } from '../infrastructure/database/prisma.service';
import { sha256Hex, TRACEABILITY_ARTIFACT_RENDERER_VERSION } from './traceability-artifacts';
import type { TraceabilityArtifactDownload, TraceabilityStore } from './traceability.store';

type TraceabilityPrisma = Pick<
  PrismaService,
  '$transaction' | 'traceabilityReport' | 'traceabilityReportArtifact' | 'activityEvent'
>;

interface ReportRow {
  id: string;
  organizationId: string;
  projectId: string;
  requirementSetId: string;
  schemaVersion: string;
  snapshot: unknown;
  snapshotSha256: string;
  capturedAt: Date;
  capturedByPersonId: string;
  createdAt: Date;
}

interface ArtifactRow {
  id: string;
  traceabilityReportId: string;
  format: string;
  contentSha256: string;
  rendererVersion: string;
  createdAt: Date;
}

function asJson(value: unknown): Prisma.InputJsonValue {
  return value as Prisma.InputJsonValue;
}

function snapshotSha256(snapshot: TraceabilityReportSnapshotV1): string {
  return sha256Hex(new TextEncoder().encode(traceabilitySnapshotCanonicalJson(snapshot)));
}

function toArtifact(row: ArtifactRow): TraceabilityReportArtifact {
  return TraceabilityReportArtifactSchema.parse({
    id: row.id,
    traceabilityReportId: row.traceabilityReportId,
    format: TraceabilityReportArtifactFormatSchema.parse(row.format),
    contentSha256: row.contentSha256,
    rendererVersion: row.rendererVersion,
    createdAt: row.createdAt.toISOString(),
  });
}

function toReport(row: ReportRow, artifacts: TraceabilityReportArtifact[]): TraceabilityReport {
  const snapshot = TraceabilityReportSnapshotV1Schema.parse(row.snapshot);
  if (snapshotSha256(snapshot) !== row.snapshotSha256) {
    throw new ForgeOpsError('INTERNAL', 'The stored traceability report hash is invalid.');
  }
  if (
    artifacts.length !== 2 ||
    artifacts[0]?.format !== 'CSV' ||
    artifacts[1]?.format !== 'XLSX' ||
    artifacts.some((artifact) => artifact.traceabilityReportId !== row.id)
  ) {
    throw new ForgeOpsError('INTERNAL', 'The stored traceability artifact set is invalid.');
  }
  return TraceabilityReportSchema.parse({
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    requirementSetId: row.requirementSetId,
    schemaVersion: row.schemaVersion,
    snapshot,
    snapshotSha256: row.snapshotSha256,
    capturedAt: row.capturedAt.toISOString(),
    capturedByPersonId: row.capturedByPersonId,
    createdAt: row.createdAt.toISOString(),
    artifacts,
  });
}

function toListItem(
  row: ReportRow,
  artifacts: TraceabilityReportArtifact[],
): TraceabilityReportListItem {
  const report = toReport(row, artifacts);
  return TraceabilityReportListItemSchema.parse({
    id: report.id,
    organizationId: report.organizationId,
    projectId: report.projectId,
    requirementSetId: report.requirementSetId,
    schemaVersion: report.schemaVersion,
    snapshotSha256: report.snapshotSha256,
    capturedAt: report.capturedAt,
    capturedByPersonId: report.capturedByPersonId,
    createdAt: report.createdAt,
    artifacts: report.artifacts,
    rowCount: report.snapshot.rows.length,
  });
}

@Injectable()
export class PrismaTraceabilityStore implements TraceabilityStore {
  constructor(
    @Inject(PrismaService) private readonly prisma: TraceabilityPrisma,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async captureReport(params: {
    organizationId: string;
    actorPersonId: string;
    actorSessionId: string | null;
    snapshot: TraceabilityReportSnapshotV1;
    csvBytes: Uint8Array;
    xlsxBytes: Uint8Array;
  }): Promise<TraceabilityReport> {
    const snapshot = TraceabilityReportSnapshotV1Schema.parse(params.snapshot);
    if (
      snapshot.organizationId !== params.organizationId ||
      snapshot.capturedByPersonId !== params.actorPersonId
    ) {
      throw new ForgeOpsError('BAD_REQUEST', 'The report snapshot attribution is invalid.');
    }

    const reportId = uuidv7();
    const reportSnapshotSha256 = snapshotSha256(snapshot);
    const csvSha256 = sha256Hex(params.csvBytes);
    const xlsxSha256 = sha256Hex(params.xlsxBytes);

    return this.prisma.$transaction(async (transaction) => {
      const reportRow = await transaction.traceabilityReport.create({
        data: {
          id: reportId,
          organizationId: params.organizationId,
          projectId: snapshot.projectId,
          requirementSetId: snapshot.requirementSetId,
          capturedByPersonId: params.actorPersonId,
          capturedBySessionId: params.actorSessionId ?? null,
          capturedAt: new Date(snapshot.capturedAt),
          schemaVersion: snapshot.schemaVersion,
          snapshot: asJson(snapshot),
          snapshotSha256: reportSnapshotSha256,
        },
      });

      await transaction.traceabilityReportArtifact.createMany({
        data: [
          {
            id: uuidv7(),
            organizationId: params.organizationId,
            traceabilityReportId: reportId,
            format: 'CSV',
            content: Buffer.from(params.csvBytes),
            contentSha256: csvSha256,
            rendererVersion: TRACEABILITY_ARTIFACT_RENDERER_VERSION,
          },
          {
            id: uuidv7(),
            organizationId: params.organizationId,
            traceabilityReportId: reportId,
            format: 'XLSX',
            content: Buffer.from(params.xlsxBytes),
            contentSha256: xlsxSha256,
            rendererVersion: TRACEABILITY_ARTIFACT_RENDERER_VERSION,
          },
        ],
      });

      const artifactRows = await transaction.traceabilityReportArtifact.findMany({
        where: { organizationId: params.organizationId, traceabilityReportId: reportId },
        orderBy: [{ format: 'asc' }, { id: 'asc' }],
      });
      const artifacts = artifactRows.map(toArtifact);

      await this.audit.record(transaction, {
        organizationId: params.organizationId,
        actorPersonId: params.actorPersonId,
        actorSessionId: params.actorSessionId,
        action: 'traceability.report.capture',
        objectType: 'TraceabilityReport',
        objectId: reportId,
        summary: `Captured traceability report for requirement set ${snapshot.requirementSetId}.`,
        details: {
          projectId: snapshot.projectId,
          requirementSetId: snapshot.requirementSetId,
          rowCount: snapshot.rows.length,
          snapshotSha256: reportSnapshotSha256,
          csvSha256,
          xlsxSha256,
          rendererVersion: TRACEABILITY_ARTIFACT_RENDERER_VERSION,
        },
      });

      return toReport(reportRow, artifacts);
    });
  }

  async listReports(
    organizationId: string,
    projectId: string,
    requirementSetId: string,
  ): Promise<TraceabilityReportListItem[]> {
    const rows = await this.prisma.traceabilityReport.findMany({
      where: { organizationId, projectId, requirementSetId },
      orderBy: [{ capturedAt: 'desc' }, { id: 'desc' }],
    });
    const artifactsByReport = await this.loadArtifactMetadata(
      organizationId,
      rows.map((row) => row.id),
    );
    return rows.map((row) => toListItem(row, artifactsByReport.get(row.id) ?? []));
  }

  async getReport(organizationId: string, reportId: string): Promise<TraceabilityReport | null> {
    const row = await this.prisma.traceabilityReport.findFirst({
      where: { organizationId, id: reportId },
    });
    if (!row) return null;
    const artifactsByReport = await this.loadArtifactMetadata(organizationId, [row.id]);
    return toReport(row, artifactsByReport.get(row.id) ?? []);
  }

  async getArtifact(
    organizationId: string,
    reportId: string,
    format: TraceabilityReportArtifactFormat,
  ): Promise<TraceabilityArtifactDownload | null> {
    const row = await this.prisma.traceabilityReportArtifact.findFirst({
      where: { organizationId, traceabilityReportId: reportId, format },
    });
    if (!row) return null;
    const bytes = Uint8Array.from(row.content);
    if (sha256Hex(bytes) !== row.contentSha256) {
      throw new ForgeOpsError('INTERNAL', 'The stored traceability artifact hash is invalid.');
    }
    return { artifact: toArtifact(row), bytes };
  }

  private async loadArtifactMetadata(
    organizationId: string,
    reportIds: string[],
  ): Promise<Map<string, TraceabilityReportArtifact[]>> {
    if (reportIds.length === 0) return new Map();
    const rows = await this.prisma.traceabilityReportArtifact.findMany({
      where: { organizationId, traceabilityReportId: { in: reportIds } },
      orderBy: [{ format: 'asc' }, { id: 'asc' }],
    });
    const result = new Map<string, TraceabilityReportArtifact[]>();
    for (const row of rows) {
      const artifacts = result.get(row.traceabilityReportId) ?? [];
      artifacts.push(toArtifact(row));
      result.set(row.traceabilityReportId, artifacts);
    }
    return result;
  }
}
